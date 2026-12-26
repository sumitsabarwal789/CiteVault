import type { Db } from "../db/pool.js";

/**
 * Figures across all users. These are the only queries that aren't limited to
 * one tenant, so call them only from routes behind requireAdmin. They return
 * counts and document titles, never document text.
 */

export interface AdminTotals {
  users: number;
  newUsers: number;
  documents: number;
  newDocuments: number;
  storageBytes: number;
  answers: number;
  failedRequests: number;
  tokens: number;
}

export interface AdminDay {
  /** UTC date, YYYY-MM-DD. */
  day: string;
  cloud: number;
  ollama: number;
}

export interface AdminModelUsage {
  provider: string;
  model: string | null;
  operation: string;
  requests: number;
  failed: number;
  promptTokens: number;
  completionTokens: number;
  medianLatencyMs: number | null;
}

export interface AdminUser {
  id: string;
  email: string;
  displayName: string | null;
  signIn: string[];
  createdAt: string;
  lastActiveAt: string | null;
  documents: number;
  storageBytes: number;
  answers: number;
  embeddingTokensToday: number;
  generationTokensToday: number;
}

export interface AdminProblemDocument {
  id: string;
  title: string;
  email: string;
  status: string;
  error: string | null;
  updatedAt: string;
}

export const ADMIN_USER_LIMIT = 100;

/** The period is today plus the `days - 1` days before it, in UTC like the token caps. */
const PERIOD_START = `(date_trunc('day', now() AT TIME ZONE 'UTC') - ($1::int - 1) * interval '1 day') AT TIME ZONE 'UTC'`;
/** Answers the user stopped themselves aren't failures. */
const FAILED = `NOT success AND metadata->>'aborted' IS DISTINCT FROM 'true'`;

export async function getAdminTotals(db: Db, days: number): Promise<AdminTotals> {
  const { rows } = await db.query<AdminTotals>(
    `SELECT u.*, d.*, l.*
       FROM (SELECT count(*)::int AS "users",
                    count(*) FILTER (WHERE created_at >= ${PERIOD_START})::int AS "newUsers"
               FROM users) u,
            (SELECT count(*)::int AS "documents",
                    count(*) FILTER (WHERE created_at >= ${PERIOD_START})::int AS "newDocuments",
                    COALESCE(sum(byte_size), 0)::float8 AS "storageBytes"
               FROM documents) d,
            (SELECT count(*) FILTER (WHERE operation = 'chat' AND success)::int AS "answers",
                    count(*) FILTER (WHERE ${FAILED})::int AS "failedRequests",
                    COALESCE(sum(prompt_tokens::bigint + completion_tokens), 0)::float8 AS "tokens"
               FROM usage_logs WHERE created_at >= ${PERIOD_START}) l`,
    [days],
  );
  return rows[0]!;
}

/** Answers per day, including days with none. */
export async function getAdminDaily(db: Db, days: number): Promise<AdminDay[]> {
  const { rows } = await db.query<AdminDay>(
    `SELECT to_char(g.day, 'YYYY-MM-DD') AS "day",
            count(l.id) FILTER (WHERE l.provider <> 'ollama')::int AS "cloud",
            count(l.id) FILTER (WHERE l.provider = 'ollama')::int AS "ollama"
       FROM generate_series(
              date_trunc('day', now() AT TIME ZONE 'UTC') - ($1::int - 1) * interval '1 day',
              date_trunc('day', now() AT TIME ZONE 'UTC'),
              interval '1 day') AS g(day)
       LEFT JOIN usage_logs l
         ON l.operation = 'chat' AND l.success
        AND l.created_at >= g.day AT TIME ZONE 'UTC'
        AND l.created_at < (g.day + interval '1 day') AT TIME ZONE 'UTC'
      GROUP BY g.day ORDER BY g.day`,
    [days],
  );
  return rows;
}

export async function getAdminModelUsage(db: Db, days: number): Promise<AdminModelUsage[]> {
  const { rows } = await db.query<AdminModelUsage>(
    `SELECT provider, model, operation,
            count(*)::int AS "requests",
            count(*) FILTER (WHERE ${FAILED})::int AS "failed",
            sum(prompt_tokens)::float8 AS "promptTokens",
            sum(completion_tokens)::float8 AS "completionTokens",
            (percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE success))::float8 AS "medianLatencyMs"
       FROM usage_logs WHERE created_at >= ${PERIOD_START}
      GROUP BY provider, model, operation
      ORDER BY count(*) DESC, model`,
    [days],
  );
  return rows;
}

/** The most recently active users. "answers" covers the period; everything else is current. */
export async function listAdminUsers(db: Db, days: number): Promise<AdminUser[]> {
  const { rows } = await db.query<AdminUser>(
    `SELECT u.id, u.email, u.display_name AS "displayName", u.created_at AS "createdAt",
            array_remove(ARRAY[CASE WHEN u.password_hash IS NOT NULL THEN 'password' END], NULL)
              || COALESCE(i.providers, ARRAY[]::text[]) AS "signIn",
            GREATEST(l.last_used, d.last_upload, i.last_login) AS "lastActiveAt",
            COALESCE(d.documents, 0)::int AS "documents",
            COALESCE(d.bytes, 0)::float8 AS "storageBytes",
            COALESCE(l.answers, 0)::int AS "answers",
            COALESCE(b.embedding, 0)::float8 AS "embeddingTokensToday",
            COALESCE(b.generation, 0)::float8 AS "generationTokensToday"
       FROM users u
       LEFT JOIN (SELECT user_id, count(*) AS documents, sum(byte_size) AS bytes, max(created_at) AS last_upload
                    FROM documents GROUP BY user_id) d ON d.user_id = u.id
       LEFT JOIN (SELECT user_id, max(created_at) AS last_used,
                         count(*) FILTER (WHERE operation = 'chat' AND success AND created_at >= ${PERIOD_START}) AS answers
                    FROM usage_logs GROUP BY user_id) l ON l.user_id = u.id
       LEFT JOIN (SELECT user_id, array_agg(DISTINCT provider) AS providers, max(last_login_at) AS last_login
                    FROM user_identities GROUP BY user_id) i ON i.user_id = u.id
       LEFT JOIN (SELECT user_id,
                         sum(tokens) FILTER (WHERE kind = 'embedding') AS embedding,
                         sum(tokens) FILTER (WHERE kind = 'generation') AS generation
                    FROM token_budgets WHERE day = (now() AT TIME ZONE 'UTC')::date
                   GROUP BY user_id) b ON b.user_id = u.id
      ORDER BY GREATEST(l.last_used, d.last_upload, i.last_login, u.created_at) DESC, u.id
      LIMIT ${ADMIN_USER_LIMIT}`,
    [days],
  );
  return rows;
}

/** Documents that failed, or have been waiting long enough that something is probably wrong. */
export async function listProblemDocuments(db: Db): Promise<AdminProblemDocument[]> {
  const { rows } = await db.query<AdminProblemDocument>(
    `SELECT d.id, d.title, u.email, d.status, d.error, d.updated_at AS "updatedAt"
       FROM documents d JOIN users u ON u.id = d.user_id
      WHERE d.status = 'failed'
         OR (d.status IN ('pending', 'processing') AND d.updated_at < now() - interval '15 minutes')
      ORDER BY d.updated_at DESC LIMIT 50`,
  );
  return rows;
}
