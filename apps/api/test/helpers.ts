import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import type { Env } from "../src/config/env.js";
import type { Db } from "../src/db/pool.js";

export async function createUser(db: Db): Promise<string> {
  const { rows } = await db.query<{ id: string }>("INSERT INTO users (email) VALUES ($1) RETURNING id", [
    `smoke-${randomUUID()}@test.local`,
  ]);
  const id = rows[0]?.id;
  if (!id) throw new Error("user insert failed");
  return id;
}

export function signToken(env: Env, sub: string, overrides: { secret?: string; exp?: string } = {}) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuer(env.AUTH_JWT_ISSUER)
    .setAudience(env.AUTH_JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(overrides.exp ?? "5m")
    .sign(new TextEncoder().encode(overrides.secret ?? env.AUTH_JWT_SECRET));
}

/** Deterministic unit vector with a spike at `hot`, for predictable cosine ranking. */
export function spikeVector(dim: number, hot: number): number[] {
  const v = new Array<number>(dim).fill(0.001);
  v[hot] = 1;
  return v;
}
