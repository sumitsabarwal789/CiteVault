import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { Db } from "../db/pool.js";

type CheckStatus = "ok" | "error";

async function timed(fn: () => Promise<unknown>, timeoutMs = 2_000): Promise<{ status: CheckStatus; latencyMs: number; error?: string }> {
  const start = performance.now();
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs).unref()),
    ]);
    return { status: "ok", latencyMs: Math.round(performance.now() - start) };
  } catch (err) {
    return { status: "error", latencyMs: Math.round(performance.now() - start), error: (err as Error).message };
  }
}

export function healthRoutes(deps: { db: Db; redis: Redis; llmProvider: string; llmConfigured: boolean }) {
  return async function (app: FastifyInstance) {
    // Liveness: the process is up. No dependencies.
    app.get("/health/live", { config: { public: true } }, async () => ({ status: "ok" }));

    // Readiness: Postgres (with pgvector + migrations applied) and Redis respond.
    app.get("/health", { config: { public: true } }, async (_request, reply) => {
      const [postgres, redis] = await Promise.all([
        timed(async () => {
          const { rows } = await deps.db.query<{ vector: string | null; migrated: boolean }>(
            `SELECT (SELECT extversion FROM pg_extension WHERE extname = 'vector') AS vector,
                    to_regclass('public.document_chunks') IS NOT NULL AS migrated`,
          );
          if (!rows[0]?.vector) throw new Error("pgvector extension not installed");
          if (!rows[0].migrated) throw new Error("migrations not applied");
        }),
        timed(async () => {
          const pong = await deps.redis.ping();
          if (pong !== "PONG") throw new Error(`unexpected PING reply: ${pong}`);
        }),
      ]);
      const ok = postgres.status === "ok" && redis.status === "ok";
      return reply.code(ok ? 200 : 503).send({
        status: ok ? "ok" : "degraded",
        checks: { postgres, redis },
        llm: { provider: deps.llmProvider, configured: deps.llmConfigured },
      });
    });
  };
}
