import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { Env } from "../config/env.js";
import type { Db } from "../db/pool.js";
import { notFound } from "../lib/errors.js";
import { requireTenant } from "../plugins/auth.js";
import { getUserProfile, upsertUserFromIdentity } from "../repositories/users.js";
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

export function authRoutes(deps: { env: Env; db: Db; redis: Redis }) {
  const { env, db, redis } = deps;
  const loginError = (code: string) => `${env.WEB_ORIGIN}/login?error=${encodeURIComponent(code)}`;

  return async function (app: FastifyInstance) {
    app.get("/auth/providers", { config: { public: true } }, async () => ({ providers: enabledProviders(env) }));

    app.get("/auth/:provider/start", { config: { public: true } }, async (request, reply) => {
      const { provider } = providerParams.parse(request.params);
      if (!enabledProviders(env).includes(provider)) throw notFound(`${provider} sign-in is not enabled`);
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
      return profile;
    });
  };
}
