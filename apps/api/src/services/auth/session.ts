import { SignJWT } from "jose";
import type { Env } from "../../config/env.js";
import { assertUuid } from "../../lib/tenant.js";

/** Issues the HS256 session JWT the auth plugin verifies. */
export async function signSession(env: Env, userId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(assertUuid(userId, "userId"))
    .setIssuer(env.AUTH_JWT_ISSUER)
    .setAudience(env.AUTH_JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.AUTH_SESSION_TTL_SECONDS}s`)
    .sign(new TextEncoder().encode(env.AUTH_JWT_SECRET));
}

export function sessionCookieOptions(env: Env) {
  return {
    path: "/",
    httpOnly: true,
    secure: env.AUTH_COOKIE_SECURE,
    // Lax: sent on top-level navigations (the OAuth redirect back) but not on
    // cross-site subresource or form POSTs. CSRF is also checked via Origin.
    sameSite: "lax" as const,
    maxAge: env.AUTH_SESSION_TTL_SECONDS,
    ...(env.AUTH_COOKIE_DOMAIN ? { domain: env.AUTH_COOKIE_DOMAIN } : {}),
  };
}
