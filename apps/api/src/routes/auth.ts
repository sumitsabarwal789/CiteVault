import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { Env } from "../config/env.js";
import type { Db } from "../db/pool.js";
import { HttpError, notFound, unauthorized } from "../lib/errors.js";
import { createTenantScope } from "../lib/tenant.js";
import { requireTenant } from "../plugins/auth.js";
import {
  createPasswordUser,
  EmailTakenError,
  findPasswordCredentials,
  getUserProfile,
  upsertUserFromIdentity,
} from "../repositories/users.js";
import { dummyHash, hashPassword, PASSWORD_MAX, PASSWORD_MIN, verifyPassword } from "../services/auth/password.js";
import {
  authorizeUrl,
  completeAuth,
  enabledProviders,
  newAuthAttempt,
  OAuthError,
  safeReturnTo,
  type OAuthProviderName,
} from "../services/auth/oauth.js";
import { sessionCookieOptions, signSession } from "../services/auth/session.js";
import { isAdminEmail } from "./admin.js";

const STATE_TTL_SECONDS = 600;
const stateKey = (state: string) => `oauth:state:${state}`;

const providerParams = z.object({ provider: z.enum(["github", "google"]) });
const startQuery = z.object({ returnTo: z.string().optional() });
const callbackQuery = z.object({
  code: z.string().min(1).max(2048).optional(),
  state: z.string().min(1).max(256).optional(),
  error: z.string().max(256).optional(),
});
const storedState = z.object({
  provider: z.enum(["github", "google"]),
  verifier: z.string().min(43),
  returnTo: z.string(),
});

const email = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email({ message: "Enter a valid email address" }));
const registerBody = z.object({
  email,
  password: z
    .string()
    .min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters`)
    .max(PASSWORD_MAX, `Password must be at most ${PASSWORD_MAX} characters`),
  displayName: z.string().trim().min(1).max(100).optional(),
});
// Login doesn't enforce the length policy (only the cost cap), so a policy
// change never locks out existing accounts.
const loginBody = z.object({ email, password: z.string().min(1).max(PASSWORD_MAX) });

export function authRoutes(deps: { env: Env; db: Db; redis: Redis | null }) {
  const { env, db, redis } = deps;
  const loginError = (code: string) => `${env.WEB_ORIGIN}/login?error=${encodeURIComponent(code)}`;
  const trustedOrigins = [env.WEB_ORIGIN, env.API_PUBLIC_URL];
  const authLimit = { rateLimit: { max: env.RATE_LIMIT_AUTH_MAX, timeWindow: "1 minute" } };

  /**
   * Register/login set a session cookie, so a cross-site form must not be able
   * to call them (login CSRF). Browsers always send Origin on these POSTs; API
   * clients without one are allowed.
   */
  const assertTrustedOrigin = (request: FastifyRequest) => {
    const origin = request.headers.origin;
    if (origin !== undefined && !trustedOrigins.includes(origin)) {
      throw new HttpError(403, "CSRF_REJECTED", "Cross-site request rejected");
    }
  };

  /** With SIGNUPS=admin, nobody but the admin can have an account. */
  const canHaveAccount = (address: string) => env.SIGNUPS === "open" || isAdminEmail(env, address);

  /** Sets the session cookie and returns the profile plus the token for API clients. */
  const startSession = async (reply: FastifyReply, userId: string) => {
    const token = await signSession(env, userId);
    reply.setCookie(env.AUTH_COOKIE_NAME, token, sessionCookieOptions(env));
    const user = await getUserProfile(db, createTenantScope(userId));
    return { user, token, expiresIn: env.AUTH_SESSION_TTL_SECONDS };
  };

  return async function (app: FastifyInstance) {
    app.get("/auth/providers", { config: { public: true } }, async () => ({
      providers: enabledProviders(env),
      password: true,
    }));

    app.post("/auth/register", { config: { public: true, ...authLimit } }, async (request, reply) => {
      assertTrustedOrigin(request);
      const body = registerBody.parse(request.body);
      if (!canHaveAccount(body.email)) throw new HttpError(403, "SIGNUPS_CLOSED", "Sign-up is closed on this site");
      const passwordHash = await hashPassword(body.password);
      let userId: string;
      try {
        userId = await createPasswordUser(db, { email: body.email, passwordHash, displayName: body.displayName ?? null });
      } catch (err) {
        if (err instanceof EmailTakenError) throw new HttpError(409, "EMAIL_TAKEN", err.message);
        throw err;
      }
      request.log.info({ userId }, "user registered");
      return reply.code(201).send(await startSession(reply, userId));
    });

    app.post("/auth/login", { config: { public: true, ...authLimit } }, async (request, reply) => {
      assertTrustedOrigin(request);
      const body = loginBody.parse(request.body);
      const creds = await findPasswordCredentials(db, body.email);
      // Always run one scrypt verification so response time doesn't reveal
      // whether the email exists or has a password.
      const ok = await verifyPassword(body.password, creds?.passwordHash ?? (await dummyHash()));
      if (!creds?.passwordHash || !ok) throw unauthorized("Invalid email or password");
      return reply.send(await startSession(reply, creds.id));
    });

    app.get("/auth/:provider/start", { config: { public: true } }, async (request, reply) => {
      const { provider } = providerParams.parse(request.params);
      if (!enabledProviders(env).includes(provider)) throw notFound(`${provider} sign-in is not enabled`);
      if (!redis) throw notFound("OAuth sign-in needs Redis");
      const { returnTo } = startQuery.parse(request.query);

      const attempt = newAuthAttempt();
      await redis.set(
        stateKey(attempt.state),
        JSON.stringify({ provider, verifier: attempt.verifier, returnTo: safeReturnTo(returnTo) }),
        "EX",
        STATE_TTL_SECONDS,
      );
      return reply.redirect(authorizeUrl(env, provider, attempt.state, attempt.challenge), 302);
    });

    app.get("/auth/:provider/callback", { config: { public: true } }, async (request, reply) => {
      const { provider } = providerParams.parse(request.params);
      if (!redis) throw notFound("OAuth sign-in needs Redis");
      const q = callbackQuery.safeParse(request.query);
      if (!q.success || !q.data.state) return reply.redirect(loginError("invalid_request"), 302);

      // One-time use: GETDEL so a replayed callback finds nothing.
      const raw = await redis.getdel(stateKey(q.data.state));
      const saved = raw ? storedState.safeParse(JSON.parse(raw)) : null;
      if (!saved?.success || saved.data.provider !== provider) return reply.redirect(loginError("invalid_state"), 302);

      if (q.data.error) return reply.redirect(loginError(q.data.error === "access_denied" ? "access_denied" : "oauth_failed"), 302);
      if (!q.data.code) return reply.redirect(loginError("invalid_request"), 302);

      try {
        const identity = await completeAuth(env, provider as OAuthProviderName, q.data.code, saved.data.verifier);
        if (!canHaveAccount(identity.email)) return reply.redirect(loginError("signups_closed"), 302);
        const userId = await upsertUserFromIdentity(db, identity);
        const token = await signSession(env, userId);
        reply.setCookie(env.AUTH_COOKIE_NAME, token, sessionCookieOptions(env));
        request.log.info({ provider, userId }, "user signed in");
        return reply.redirect(`${env.WEB_ORIGIN}${safeReturnTo(saved.data.returnTo)}`, 302);
      } catch (err) {
        request.log.warn({ err, provider }, "oauth callback failed");
        const code = err instanceof OAuthError && /verified email/.test(err.message) ? "email_unverified" : "oauth_failed";
        return reply.redirect(loginError(code), 302);
      }
    });

    app.post("/auth/logout", { config: { public: true } }, async (_request, reply) => {
      const { maxAge: _maxAge, ...opts } = sessionCookieOptions(env);
      reply.clearCookie(env.AUTH_COOKIE_NAME, opts);
      return reply.code(204).send();
    });

    app.get("/auth/me", async (request) => {
      const profile = await getUserProfile(db, requireTenant(request));
      if (!profile) throw notFound("User not found");
      return { ...profile, isAdmin: isAdminEmail(env, profile.email) };
    });
  };
}
