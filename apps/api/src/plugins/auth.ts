import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { jwtVerify, errors as joseErrors } from "jose";
import type { Db } from "../db/pool.js";
import { HttpError, unauthorized } from "../lib/errors.js";
import { createTenantScope, type TenantScope } from "../lib/tenant.js";
import { userExists } from "../repositories/users.js";

declare module "fastify" {
  interface FastifyContextConfig {
    /** Set `config: { public: true }` on a route to skip authentication. */
    public?: boolean;
  }
  interface FastifyRequest {
    /** Set on every non-public route once the session is verified. */
    tenant: TenantScope | null;
  }
}

export interface AuthOptions {
  db: Db;
  secret: string;
  issuer: string;
  audience: string;
  cookieName: string;
  /** Origins allowed to make cookie-authenticated state-changing requests. */
  trustedOrigins: string[];
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Deny-by-default authentication. Every route requires a valid HS256 JWT,
 * from `Authorization: Bearer` (API clients) or the session cookie (browser),
 * whose `sub` is an existing users.id, unless the route opts out with
 * `config.public = true`. Unknown routes also get 401.
 *
 * Cookie-authenticated unsafe requests must carry an Origin header from
 * `trustedOrigins` (CSRF defence on top of SameSite=Lax). Bearer requests are
 * exempt because browsers never attach that header automatically.
 */
async function authPlugin(app: FastifyInstance, opts: AuthOptions) {
  const key = new TextEncoder().encode(opts.secret);

  app.decorateRequest("tenant", null);

  app.addHook("onRequest", async (request: FastifyRequest) => {
    if (request.method === "OPTIONS") return; // CORS preflight carries no credentials
    if (request.routeOptions.config?.public === true) return;

    const header = request.headers.authorization;
    const bearer = typeof header === "string" ? /^Bearer\s+(\S+)$/i.exec(header)?.[1] : undefined;
    const cookie = request.cookies?.[opts.cookieName];
    const token = bearer ?? cookie;
    if (!token) throw unauthorized();

    if (!bearer && !SAFE_METHODS.has(request.method)) {
      const origin = request.headers.origin;
      if (!origin || !opts.trustedOrigins.includes(origin)) {
        throw new HttpError(403, "CSRF_REJECTED", "Cross-site request rejected");
      }
    }

    let sub: string | undefined;
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ["HS256"],
        issuer: opts.issuer,
        audience: opts.audience,
        requiredClaims: ["sub", "exp"],
      });
      sub = payload.sub;
    } catch (err) {
      if (err instanceof joseErrors.JOSEError) {
        request.log.debug({ code: err.code }, "jwt rejected");
        throw unauthorized("Invalid or expired session");
      }
      throw err;
    }

    let scope: TenantScope;
    try {
      scope = createTenantScope(sub ?? "");
    } catch {
      throw unauthorized("Invalid token subject");
    }

    // The token alone is not enough: the user must still exist.
    if (!(await userExists(opts.db, scope))) throw unauthorized("Unknown user");

    request.tenant = scope;
  });
}

export default fp(authPlugin, { name: "auth", dependencies: ["@fastify/cookie"] });

/** For handlers on protected routes: returns the scope or fails closed. */
export function requireTenant(request: FastifyRequest): TenantScope {
  if (!request.tenant) throw unauthorized();
  return request.tenant;
}
