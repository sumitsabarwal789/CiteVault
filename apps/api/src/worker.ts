import { UnrecoverableError, Worker } from "bullmq";
import { pino } from "pino";
import { loadEnv } from "./config/env.js";
import { assertEmbeddingDim } from "./db/capabilities.js";
import { createPool } from "./db/pool.js";
import { createTenantScope } from "./lib/tenant.js";
import { buildLoggerOptions } from "./lib/logger.js";
import { setDocumentStatus } from "./repositories/documents.js";
import { IngestPermanentError } from "./services/ingest/errors.js";
import { processIngestJob, type IngestJobData } from "./services/ingest/process.js";
import { INGEST_QUEUE } from "./services/ingest/queue.js";
import { llmAccessor } from "./services/llm/index.js";
import { createStorage } from "./services/storage/index.js";

async function main() {
  const env = loadEnv();
  if (!env.REDIS_URL) throw new Error("REDIS_URL is not set; the worker takes its jobs from Redis");
  const log = pino(buildLoggerOptions(env)).child({ component: "ingest-worker" });
  const db = createPool(env.DATABASE_URL);
  await assertEmbeddingDim(db, env.EMBEDDING_DIM);
  const storage = createStorage(env, db);
  await storage.init();
  const llm = llmAccessor(env);
  if (!llm.configured) {
    // Stay up without taking jobs, so a container doesn't crash-loop and
    // uploads wait in the queue until a provider is configured and the
    // worker restarted.
    const msg = `LLM provider "${env.LLM_PROVIDER}" is not configured (set CLOUD_LLM_API_KEY or LLM_PROVIDER=ollama or auto); not processing documents`;
    log.error(msg);
    const timer = setInterval(() => log.error(msg), 5 * 60_000);
    const stop = () => {
      clearInterval(timer);
      void db.end().finally(() => process.exit(0));
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    return;
  }

  const deps = {
    db,
    storage,
    llm: llm.get,
    log,
    config: {
      chunkChars: env.INGEST_CHUNK_CHARS,
      chunkOverlap: env.INGEST_CHUNK_OVERLAP,
      embedBatch: env.INGEST_EMBED_BATCH,
      embeddingDim: env.EMBEDDING_DIM,
      dailyEmbeddingTokens: env.DAILY_EMBEDDING_TOKEN_CAP,
    },
  };

  const worker = new Worker<IngestJobData>(
    INGEST_QUEUE,
    async (job) => {
      try {
        return await processIngestJob(deps, job.data);
      } catch (err) {
        // Don't burn retries on files that will never parse.
        if (err instanceof IngestPermanentError) throw new UnrecoverableError(err.message);
        throw err;
      }
    },
    { connection: { url: env.REDIS_URL, maxRetriesPerRequest: null }, concurrency: env.INGEST_CONCURRENCY },
  );

  worker.on("failed", (job, err) => {
    if (!job) return;
    const final = err instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
    log.warn({ jobId: job.id, docId: job.data.docId, attempt: job.attemptsMade, final }, "ingest job failed");
    if (final && !(err instanceof UnrecoverableError)) {
      void setDocumentStatus(db, createTenantScope(job.data.userId), job.data.docId, "failed", {
        error: `Processing failed after ${job.attemptsMade} attempts`,
      }).catch(() => undefined);
    }
  });
  worker.on("error", (err) => log.error({ err }, "worker error"));
  log.info({ concurrency: env.INGEST_CONCURRENCY, provider: llm.name }, "ingest worker started");

  const shutdown = async (signal: string) => {
    log.info({ signal }, "shutting down worker");
    await worker.close();
    await db.end();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
