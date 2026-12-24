/**
 * Local development only: upserts a user by email and prints a short-lived
 * JWT for it, signed with AUTH_JWT_SECRET from .env.
 *   npm run token:dev -w @citevault/api -- dev@example.com
 */
import pg from "pg";
import { SignJWT } from "jose";
import { loadEnv } from "../src/config/env.js";

const env = loadEnv();
if (env.NODE_ENV === "production") {
  console.error("Refusing to mint dev tokens with NODE_ENV=production");
  process.exit(1);
}
const email = process.argv[2] ?? "dev@example.com";

const client = new pg.Client({ connectionString: env.DATABASE_URL });
await client.connect();
try {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO users (email) VALUES ($1)
     ON CONFLICT (lower(email)) DO UPDATE SET email = EXCLUDED.email
     RETURNING id`,
    [email],
  );
  const userId = rows[0]?.id;
  if (!userId) throw new Error("Failed to upsert user");
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(env.AUTH_JWT_ISSUER)
    .setAudience(env.AUTH_JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(env.AUTH_JWT_SECRET));
  console.log(`user_id=${userId}`);
  console.log(token);
} finally {
  await client.end();
}
