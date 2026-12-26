import type { Db } from "../db/pool.js";
import { HttpError } from "../lib/errors.js";
import { requireScope, type TenantScope } from "../lib/tenant.js";

export type BudgetKind = "embedding" | "generation";

export class TokenCapError extends HttpError {
  constructor(kind: BudgetKind) {
    const what = kind === "embedding" ? "document processing and search" : "chat";
    super(429, "DAILY_TOKEN_CAP", `You've reached today's ${what} limit. It resets at midnight UTC.`);
    this.name = "TokenCapError";
  }
}

export interface TokenReservation {
  /** Replaces the reserved amount with what was actually spent. Call once. */
  settle(actualTokens: number): Promise<void>;
}

/** Rough size of a text in tokens, for reservations and for providers that report no usage. */
export function estimateTokens(chars: number): number {
  return Math.ceil(chars / 4);
}

/**
 * Takes `tokens` out of the scoped user's budget for today, or throws
 * TokenCapError. Check and update are one statement, so parallel requests
 * can't all pass on the same remaining balance. If the process dies before
 * settle(), the reservation stays counted until the day ends.
 */
export async function reserveTokens(
  db: Db,
  scope: TenantScope,
  kind: BudgetKind,
  tokens: number,
  cap: number,
): Promise<TokenReservation> {
  const userId = requireScope(scope);
  const reserved = Math.max(0, Math.ceil(tokens));
  const { rows } = await db.query<{ day: string }>(
    `INSERT INTO token_budgets AS b (user_id, day, kind, tokens)
     SELECT $1::uuid, (now() AT TIME ZONE 'UTC')::date, $2::text, $3::bigint
      WHERE $3::bigint <= $4::bigint
     ON CONFLICT (user_id, day, kind) DO UPDATE
       SET tokens = b.tokens + EXCLUDED.tokens
       WHERE b.tokens + EXCLUDED.tokens <= $4::bigint
     RETURNING day::text AS day`,
    [userId, kind, reserved, cap],
  );
  const day = rows[0]?.day;
  if (!day) throw new TokenCapError(kind);

  return {
    async settle(actualTokens) {
      const delta = Math.max(0, Math.ceil(actualTokens)) - reserved;
      if (delta === 0) return;
      // `day` comes from the reservation, so a request that crosses midnight
      // settles against the day it started.
      await db.query(
        `UPDATE token_budgets SET tokens = GREATEST(0, tokens + $4::bigint)
          WHERE user_id = $1 AND day = $2::date AND kind = $3`,
        [userId, day, kind, delta],
      );
    },
  };
}

/** Throws TokenCapError if today's budget is already used up. Reserves nothing. */
export async function assertTokensLeft(db: Db, scope: TenantScope, kind: BudgetKind, cap: number): Promise<void> {
  const { rowCount } = await db.query(
    `SELECT 1 FROM token_budgets
      WHERE user_id = $1 AND day = (now() AT TIME ZONE 'UTC')::date AND kind = $2 AND tokens >= $3::bigint`,
    [requireScope(scope), kind, cap],
  );
  if (rowCount) throw new TokenCapError(kind);
}
