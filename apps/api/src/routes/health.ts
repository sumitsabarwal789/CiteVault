import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { getDbCapabilities } from "../db/capabilities.js";
import type { Db } from "../db/pool.js";
import type { ObjectStorage } from "../services/storage/index.js";

type CheckStatus = "ok" | "error";
interface Check {
  status: CheckStatus;
  latencyMs: number;
  error?: string;
  detail?: Record<string, unknown>;
}

async function timed(fn: () => Promise<Record<string, unknown> | void>, timeoutMs = 2_000): Promise<Check> {
  const start = performance.now();
  try {
    const detail = await Promise.race([
      fn(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs).unref()),
    ]);
    return { status: "ok", latencyMs: Math.round(performance.now() - start), ...(detail ? { detail } : {}) };
  } catch (err) {
    return { status: "error", latencyMs: Math.round(performance.now() - start), error: (err as Error).message };
  }
}

export function healthRoutes(deps: {
  db: Db;
  redis: Redis | null;
  storage: ObjectStorage;
  embeddingDim: number;
  llm: { name: string; configured: boolean };
}) {
  return async function (app: FastifyInstance) {
    // Liveness: the process is up. No dependencies.
    app.get("/health/live", { config: { public: true, rateLimit: false } }, async () => ({ status: "ok" }));

    // Readiness: Postgres (migrated, pgvector, matching embedding width), Redis, object storage.
    app.get("/health", { config: { public: true } }, async (_request, reply) => {
      const [postgres, redis, storage] = await Promise.all([
        timed(async () => {
          const caps = await getDbCapabilities(deps.db);
          await deps.db.query("SELECT 1");
          if (caps.embeddingDim !== deps.embeddingDim) {
            throw new Error(`EMBEDDING_DIM=${deps.embeddingDim} but schema has vector(${caps.embeddingDim})`);
          }
          return { pgvector: caps.pgvectorVersion, embeddingDim: caps.embeddingDim, iterativeScan: caps.iterativeScan };
        }),
        deps.redis &&
          timed(async () => {
            const pong = await deps.redis?.ping();
            if (pong !== "PONG") throw new Error(`unexpected PING reply: ${pong}`);
          }),
        timed(async () => {
          await deps.storage.ping();
          return { driver: deps.storage.driver };
        }),
      ]);
      const ok = [postgres, redis, storage].every((c) => !c || c.status === "ok");
      return reply.code(ok ? 200 : 503).send({
        status: ok ? "ok" : "degraded",
        checks: { postgres, ...(redis ? { redis } : {}), storage },
        llm: deps.llm,
      });
    });
  };
}
