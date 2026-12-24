import type { Db } from "../db/pool.js";
import { assertUuid, requireScope, type TenantScope } from "../lib/tenant.js";

export interface UsageEntry {
  docId?: string | null;
  operation: "embed" | "chat" | "ingest" | "search";
  provider: string;
  model?: string | null;
  promptTokens?: number;
  completionTokens?: number;
  latencyMs?: number | null;
  success?: boolean;
  metadata?: Record<string, unknown>;
}

/** Records one LLM/ingest operation for the scoped user. */
export async function logUsage(db: Db, scope: TenantScope, entry: UsageEntry): Promise<void> {
  const userId = requireScope(scope);
  const docId = entry.docId == null ? null : assertUuid(entry.docId, "docId");
  await db.query(
    `INSERT INTO usage_logs
       (user_id, doc_id, operation, provider, model, prompt_tokens, completion_tokens, latency_ms, success, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
    [
      userId,
      docId,
      entry.operation,
      entry.provider,
      entry.model ?? null,
      Math.max(0, Math.round(entry.promptTokens ?? 0)),
      Math.max(0, Math.round(entry.completionTokens ?? 0)),
      entry.latencyMs == null ? null : Math.max(0, Math.round(entry.latencyMs)),
      entry.success ?? true,
      JSON.stringify(entry.metadata ?? {}),
    ],
  );
}
