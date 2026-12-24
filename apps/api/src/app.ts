import Fastify, { type FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { ZodError } from "zod";
import type { Env } from "./config/env.js";
import { createPool, type Db } from "./db/pool.js";
import { createRedis } from "./db/redis.js";
import { HttpError, LlmError } from "./lib/errors.js";
import { buildLoggerOptions } from "./lib/logger.js";
import authPlugin from "./plugins/auth.js";
import { documentRoutes } from "./routes/documents.js";
import { healthRoutes } from "./routes/health.js";
import { lazyLlmProvider, llmConfigured } from "./services/llm/index.js";

export interface AppDeps {
  db?: Db;
  redis?: Redis;
}

export async function buildApp(env: Env, deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: buildLoggerOptions(env),
    bodyLimit: 1_048_576,
    trustProxy: env.NODE_ENV === "production",
    requestIdHeader: "x-request-id",
  });

  const ownsDb = !deps.db;
  const ownsRedis = !deps.redis;
  const db = deps.db ?? createPool(env.DATABASE_URL);
  const redis = deps.redis ?? createRedis(env.REDIS_URL);
  const configured = llmConfigured(env);

  app.addHook("onClose", async () => {
    if (ownsRedis) await redis.quit().catch(() => redis.disconnect());
    if (ownsDb) await db.end();
  });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        message: "Request validation failed",
        issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    }
    if (err instanceof LlmError) {
      request.log.error({ err, provider: err.provider }, "llm provider error");
      return reply.code(502).send({ error: "LLM_ERROR", message: "Upstream model provider failed" });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      // Fastify's own client errors (malformed JSON, payload too large, ...).
      return reply.code(status).send({ error: "BAD_REQUEST", message: (err as Error).message });
    }
    request.log.error({ err }, "unhandled error");
    return reply.code(500).send({ error: "INTERNAL_ERROR", message: "Internal server error" });
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send({ error: "NOT_FOUND", message: "Route not found" });
  });

  await app.register(authPlugin, {
    db,
    secret: env.AUTH_JWT_SECRET,
    issuer: env.AUTH_JWT_ISSUER,
    audience: env.AUTH_JWT_AUDIENCE,
  });

  await app.register(healthRoutes({ db, redis, llmProvider: env.LLM_PROVIDER, llmConfigured: configured }));
  await app.register(
    documentRoutes({ db, embeddingDim: env.EMBEDDING_DIM, llm: lazyLlmProvider(env), llmConfigured: configured }),
    { prefix: "/v1" },
  );

  return app;
}
