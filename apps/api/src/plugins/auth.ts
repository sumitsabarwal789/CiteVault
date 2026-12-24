import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { jwtVerify, errors as joseErrors } from "jose";
import type { Db } from "../db/pool.js";
import { unauthorized } from "../lib/errors.js";
import { createTenantScope, type TenantScope } from "../lib/tenant.js";

declare module "fastify" {
  interface FastifyContextConfig {
    /** Set `config: { public: true }` on a route to skip authentication. */
    public?: boolean;
  }
  interface FastifyRequest {
    /** Set on every non-public route once the bearer token is verified. */
    tenant: TenantScope | null;
  }
}

export interface AuthOptions {
  db: Db;
  secret: string;
  issuer: string;
  audience: string;
}

/**
 * Deny-by-default authentication. Every route requires a valid HS256 bearer
 * JWT whose `sub` is an existing users.id, unless the route opts out with
 * `config.public = true`. Unknown routes also get 401, so the API surface
 * isn't discoverable without credentials.
 */
async function authPlugin(app: FastifyInstance, opts: AuthOptions) {
  const key = new TextEncoder().encode(opts.secret);

  app.decorateRequest("tenant", null);

  app.addHook("onRequest", async (request: FastifyRequest) => {
    if (request.routeOptions.config?.public === true) return;

    const header = request.headers.authorization;
    const match = typeof header === "string" ? /^Bearer\s+(\S+)$/i.exec(header) : null;
    if (!match?.[1]) throw unauthorized();

    let sub: string | undefined;
    try {
      const { payload } = await jwtVerify(match[1], key, {
        algorithms: ["HS256"],
        issuer: opts.issuer,
        audience: opts.audience,
        requiredClaims: ["sub", "exp"],
      });
      sub = payload.sub;
    } catch (err) {
      if (err instanceof joseErrors.JOSEError) {
        request.log.debug({ code: err.code }, "jwt rejected");
        throw unauthorized("Invalid or expired token");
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
    const { rowCount } = await opts.db.query("SELECT 1 FROM users WHERE id = $1", [scope.userId]);
    if (rowCount !== 1) throw unauthorized("Unknown user");

    request.tenant = scope;
  });
}

export default fp(authPlugin, { name: "auth" });

/** For handlers on protected routes: returns the scope or fails closed. */
export function requireTenant(request: FastifyRequest): TenantScope {
  if (!request.tenant) throw unauthorized();
  return request.tenant;
}
