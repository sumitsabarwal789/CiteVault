import type { IncomingMessage, ServerResponse } from "node:http";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { assertEmbeddingDim } from "./db/capabilities.js";
import { createPool, type Db } from "./db/pool.js";
import { failInterruptedDocuments } from "./repositories/documents.js";
import { createInlineQueue, type InlineQueue } from "./services/ingest/inline.js";
import { processIngestJob } from "./services/ingest/process.js";
import { llmAccessor } from "./services/llm/index.js";
import { createStorage } from "./services/storage/index.js";

/* The whole API inside one serverless function: no worker, no Redis, files in Postgres. */

/** From @vercel/functions, passed in so the API doesn't depend on it. */
export interface Platform {
  /** Keeps the function alive until the promise settles, even after the response. */
  waitUntil(promise: Promise<unknown>): void;
  /** Closes idle connections before the function is paused. */
  attachDatabasePool(pool: Db): void;
}

/** Defaults that suit Vercel. Anything set in the project settings wins. */
export function vercelEnv(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  // Previews have their own address, and sign-in only accepts the address it knows.
  const host = source.VERCEL_ENV === "preview" ? source.VERCEL_URL : source.VERCEL_PROJECT_PRODUCTION_URL;
  const origin = source.WEB_ORIGIN || (host ? `https://${host}` : undefined);
  return {
    STORAGE_DRIVER: "postgres",
    LLM_PROVIDER: "cloud",
    SIGNUPS: "admin",
    // Vercel refuses request bodies over 4.5 MB. The web app shows the same limit.
    UPLOAD_MAX_BYTES: String(4 * 1024 * 1024),
    ...source,
    NODE_ENV: "production",
    // The website and the API share one address.
    ...(origin ? { WEB_ORIGIN: origin, API_PUBLIC_URL: origin } : {}),
  };
}

interface Running {
  app: FastifyInstance;
  queue: InlineQueue;
}

async function start(platform: Platform): Promise<Running> {
  const env = loadEnv(vercelEnv(process.env));
  const db = createPool(env.DATABASE_URL);
  try {
    platform.attachDatabasePool(db);
    await assertEmbeddingDim(db, env.EMBEDDING_DIM);
    const storage = createStorage(env, db);
    await storage.init();
    await failInterruptedDocuments(db);

    const llm = llmAccessor(env);
    // The app's logger only exists once it's built, and jobs only arrive after that.
    const queue = createInlineQueue((job) =>
      processIngestJob(
        {
          db,
          storage,
          llm: llm.get,
          log: app.log,
          config: {
            chunkChars: env.INGEST_CHUNK_CHARS,
            chunkOverlap: env.INGEST_CHUNK_OVERLAP,
            embedBatch: env.INGEST_EMBED_BATCH,
            embeddingDim: env.EMBEDDING_DIM,
            dailyEmbeddingTokens: env.DAILY_EMBEDDING_TOKEN_CAP,
          },
        },
        job,
      ),
    );
    const app = await buildApp(env, { db, storage, queue });
    await app.ready();
    return { app, queue };
  } catch (err) {
    await db.end().catch(() => undefined);
    throw err;
  }
}

let running: Promise<Running> | undefined;

/** Answers one request. `req.url` must be the API's own path, such as /v1/documents. */
export async function handleRequest(req: IncomingMessage, res: ServerResponse, platform: Platform): Promise<void> {
  let current: Running;
  try {
    running ??= start(platform);
    current = await running;
  } catch (err) {
    running = undefined; // try again on the next request
    console.error("API failed to start:", err instanceof Error ? err.message : err);
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "API_UNAVAILABLE", message: "The API couldn't start. See the function logs in Vercel." }));
    return;
  }

  const finished = new Promise<void>((resolve) => res.once("close", resolve));
  platform.waitUntil(finished.then(() => current.queue.idle()));
  current.app.routing(req, res);
  await finished;
}
