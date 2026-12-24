import type { Db } from "../db/pool.js";
import { requireScope, type TenantScope } from "../lib/tenant.js";

export interface UserProfile {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export async function getUserProfile(db: Db, scope: TenantScope): Promise<UserProfile | null> {
  const userId = requireScope(scope);
  const { rows } = await db.query<UserProfile>(
    `SELECT id, email, display_name AS "displayName", avatar_url AS "avatarUrl" FROM users WHERE id = $1`,
    [userId],
  );
  return rows[0] ?? null;
}

export interface ExternalIdentity {
  provider: "github" | "google";
  providerUserId: string;
  /** Must be verified by the provider; unverified emails are rejected before this call. */
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
}

/**
 * Sign-in resolution, the one pre-authentication write path. It runs before
 * any TenantScope exists because its job is to establish who the user is:
 *   1. a known (provider, subject) pair -> that user;
 *   2. else a user with the same verified email -> link the identity to them;
 *   3. else create a user and link.
 * Concurrent first sign-ins converge via the unique constraints.
 */
export async function upsertUserFromIdentity(db: Db, identity: ExternalIdentity): Promise<string> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{ userId: string }>(
      `UPDATE user_identities SET last_login_at = now(), email = $3
        WHERE provider = $1 AND provider_user_id = $2
        RETURNING user_id AS "userId"`,
      [identity.provider, identity.providerUserId, identity.email],
    );
    let userId = existing.rows[0]?.userId;

    if (!userId) {
      const user = await client.query<{ id: string }>(
        `INSERT INTO users (email, display_name, avatar_url) VALUES ($1, $2, $3)
         ON CONFLICT ((lower(email))) DO UPDATE
           SET display_name = COALESCE(users.display_name, EXCLUDED.display_name),
               avatar_url   = COALESCE(users.avatar_url, EXCLUDED.avatar_url)
         RETURNING id`,
        [identity.email, identity.displayName, identity.avatarUrl],
      );
      userId = user.rows[0]?.id;
      if (!userId) throw new Error("user upsert returned no row");
      const linked = await client.query<{ userId: string }>(
        `INSERT INTO user_identities (user_id, provider, provider_user_id, email)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (provider, provider_user_id) DO UPDATE SET last_login_at = now()
         RETURNING user_id AS "userId"`,
        [userId, identity.provider, identity.providerUserId, identity.email],
      );
      userId = linked.rows[0]?.userId ?? userId;
    }
    await client.query("COMMIT");
    return userId;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** A user scoped to themselves: true if their row still exists. */
export async function userExists(db: Db, scope: TenantScope): Promise<boolean> {
  const { rowCount } = await db.query("SELECT 1 FROM users WHERE id = $1", [requireScope(scope)]);
  return rowCount === 1;
}

export class EmailTakenError extends Error {
  constructor() {
    super("An account with this email already exists");
    this.name = "EmailTakenError";
  }
}

/**
 * Creates a password account. An email already in use (including by a
 * GitHub/Google account) is refused rather than linked: attaching a password
 * to an existing account without proving ownership would allow takeover.
 */
export async function createPasswordUser(
  db: Db,
  input: { email: string; passwordHash: string; displayName: string | null },
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO users (email, display_name, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT ((lower(email))) DO NOTHING
     RETURNING id`,
    [input.email, input.displayName, input.passwordHash],
  );
  const id = rows[0]?.id;
  if (!id) throw new EmailTakenError();
  return id;
}

/** Pre-authentication lookup for sign-in. Returns null when there is no such email. */
export async function findPasswordCredentials(db: Db, email: string): Promise<{ id: string; passwordHash: string | null } | null> {
  const { rows } = await db.query<{ id: string; passwordHash: string | null }>(
    `SELECT id, password_hash AS "passwordHash" FROM users WHERE lower(email) = lower($1)`,
    [email],
  );
  return rows[0] ?? null;
}
