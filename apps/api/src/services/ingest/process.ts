import type { Logger } from "pino";
import type { Db } from "../../db/pool.js";
import { createTenantScope } from "../../lib/tenant.js";
import { insertChunks } from "../../repositories/chunks.js";
import { getDocumentForIngest, setDocumentStatus } from "../../repositories/documents.js";
import { estimateTokens, reserveTokens, TokenCapError } from "../../repositories/tokenBudgets.js";
import { logUsage } from "../../repositories/usage.js";
import type { LlmProvider } from "../llm/provider.js";
import type { ObjectStorage } from "../storage/types.js";
import { chunkPages } from "./chunk.js";
import { IngestPermanentError } from "./errors.js";
import { extractPages } from "./extract.js";

export interface IngestJobData {
  userId: string;
  docId: string;
}

export interface IngestDeps {
  db: Db;
  storage: ObjectStorage;
  llm: () => LlmProvider;
  log: Pick<Logger, "info" | "warn" | "error">;
  config: { chunkChars: number; chunkOverlap: number; embedBatch: number; embeddingDim: number; dailyEmbeddingTokens: number };
}

export type IngestOutcome = { status: "ready"; chunks: number; pages: number | null } | { status: "skipped"; reason: string };

/**
 * Turns an uploaded document into searchable chunks:
 * fetch -> extract -> chunk -> embed -> write (replacing old chunks) -> ready.
 * All reads and writes are scoped to the job's user. On failure the document
 * is marked failed and the error rethrown so the queue can retry; permanent
 * errors are IngestPermanentError.
 */
export async function processIngestJob(deps: IngestDeps, data: IngestJobData): Promise<IngestOutcome> {
  const scope = createTenantScope(data.userId);
  const doc = await getDocumentForIngest(deps.db, scope, data.docId);
  if (!doc) return { status: "skipped", reason: "document not found (deleted?)" };
  if (!doc.storageKey) throw new IngestPermanentError("Document has no stored file");

  await setDocumentStatus(deps.db, scope, doc.id, "processing");
  try {
    const bytes = await deps.storage.get(doc.storageKey);
    const pages = await extractPages(bytes, doc.mimeType);
    const chunks = chunkPages(pages, { maxChars: deps.config.chunkChars, overlapChars: deps.config.chunkOverlap });
    if (chunks.length === 0) {
      throw new IngestPermanentError("No extractable text found (scanned PDFs need OCR, which is not supported yet)");
    }

    const llm = deps.llm();
    const embeddings: number[][] = [];
    // Reserve the whole document up front, so a file that won't fit costs nothing.
    const cap = deps.config.dailyEmbeddingTokens;
    const estimate = chunks.reduce((sum, c) => sum + estimateTokens(c.content.length), 0);
    if (estimate > cap) throw new IngestPermanentError("This document is too large for the daily processing limit");
    const reservation = await reserveTokens(deps.db, scope, "embedding", estimate, cap).catch((err: unknown) => {
      if (!(err instanceof TokenCapError)) throw err;
      throw new IngestPermanentError("Daily processing limit reached. Delete this document and upload it again after midnight UTC", {
        cause: err,
      });
    });
    let spent = 0;
    try {
      for (let i = 0; i < chunks.length; i += deps.config.embedBatch) {
        const batch = chunks.slice(i, i + deps.config.embedBatch);
        const started = performance.now();
        const res = await llm.embed(batch.map((c) => c.content));
        embeddings.push(...res.embeddings);
        const promptTokens = res.usage?.promptTokens || estimateTokens(batch.reduce((n, c) => n + c.content.length, 0));
        spent += promptTokens;
        await logUsage(deps.db, scope, {
          docId: doc.id,
          operation: "embed",
          provider: res.provider ?? llm.name,
          model: res.model,
          promptTokens,
          latencyMs: performance.now() - started,
          metadata: { stage: "ingest", inputs: batch.length },
        });
      }
    } finally {
      await reservation.settle(spent).catch((err: unknown) => deps.log.warn({ err, docId: doc.id }, "token reservation not settled"));
    }

    const written = await insertChunks(
      deps.db,
      scope,
      doc.id,
      chunks.map((c, i) => ({ ...c, embedding: embeddings[i] ?? null })),
      deps.config.embeddingDim,
      { replace: true },
    );
    const paged = pages.some((p) => p.pageNumber !== null);
    await setDocumentStatus(deps.db, scope, doc.id, "ready", { pageCount: paged ? pages.length : null });
    deps.log.info({ docId: doc.id, chunks: written }, "document ingested");
    return { status: "ready", chunks: written, pages: paged ? pages.length : null };
  } catch (err) {
    const message = err instanceof IngestPermanentError ? err.message : "Processing failed; it will be retried";
    await setDocumentStatus(deps.db, scope, doc.id, "failed", { error: message }).catch(() => undefined);
    deps.log.error({ err, docId: doc.id }, "ingestion failed");
    throw err;
  }
}
