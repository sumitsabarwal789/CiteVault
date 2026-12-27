import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { ZodError } from "zod";
import type { Env } from "./config/env.js";
import { createPool, type Db } from "./db/pool.js";
import { createRedis } from "./db/redis.js";
import { HttpError, LlmError } from "./lib/errors.js";
import { buildLoggerOptions } from "./lib/logger.js";
import authPlugin from "./plugins/auth.js";
import { adminRoutes, isAdminUser } from "./routes/admin.js";
import { authRoutes } from "./routes/auth.js";
import { documentRoutes } from "./routes/documents.js";
import { healthRoutes } from "./routes/health.js";
import { createIngestQueue, type IngestQueue } from "./services/ingest/queue.js";
import { llmAccessor } from "./services/llm/index.js";
import type { LlmProvider } from "./services/llm/provider.js";
import { createStorage, type ObjectStorage } from "./services/storage/index.js";

/** Injection points for tests; anything omitted is created from env and closed with the app. */
export interface AppDeps {
  db?: Db;
  redis?: Redis;
  storage?: ObjectStorage;
  queue?: IngestQueue;
  llm?: LlmProvider;
}

export async function buildApp(env: Env, deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: buildLoggerOptions(env),
    bodyLimit: 1_048_576,
    // A function because Fastify ignores a plain number. Safe only if every request comes through the proxy.
    trustProxy: env.NODE_ENV === "production" ? (_address, hop) => hop < env.TRUST_PROXY_HOPS : false,
    requestIdHeader: "x-request-id",
  });

  const db = deps.db ?? createPool(env.DATABASE_URL);
  const redis = deps.redis ?? (env.REDIS_URL ? createRedis(env.REDIS_URL) : null);
  const storage = deps.storage ?? createStorage(env, db);
  if (!deps.queue && !env.REDIS_URL) throw new Error("REDIS_URL is not set; uploads are queued in Redis");
  const queue = deps.queue ?? createIngestQueue(env.REDIS_URL!);
  const llm = llmAccessor(env, deps.llm, (err) => app.log.warn({ err }, "cloud model unavailable; answering with Ollama"));

  app.addHook("onClose", async () => {
    if (!deps.queue) await queue.close();
    if (redis && !deps.redis) await redis.quit().catch(() => redis.disconnect());
    if (!deps.db) await db.end();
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
      // Fastify / plugin client errors: malformed JSON, 413, 429, ...
      return reply.code(status).send({ error: (err as { code?: string }).code ?? "BAD_REQUEST", message: (err as Error).message });
    }
    request.log.error({ err }, "unhandled error");
    return reply.code(500).send({ error: "INTERNAL_ERROR", message: "Internal server error" });
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send({ error: "NOT_FOUND", message: "Route not found" });
  });

  await app.register(cors, {
    origin: [env.WEB_ORIGIN],
    credentials: true,
    methods: ["GET", "POST", "DELETE"],
    allowedHeaders: ["authorization", "content-type", "x-request-id"],
    maxAge: 600,
  });
  await app.register(cookie);
  await app.register(multipart);

  await app.register(authPlugin, {
    db,
    secret: env.AUTH_JWT_SECRET,
    issuer: env.AUTH_JWT_ISSUER,
    audience: env.AUTH_JWT_AUDIENCE,
    cookieName: env.AUTH_COOKIE_NAME,
    trustedOrigins: [env.WEB_ORIGIN, env.API_PUBLIC_URL],
  });

  // Registered after auth, so its per-route hooks run once request.tenant is set:
  // limits are per user when signed in, per IP otherwise. Counters live in Redis
  // so they hold across API instances.
  await app.register(rateLimit, {
    global: true,
    max: env.RATE_LIMIT_MAX,
    timeWindow: "1 minute",
    // Without Redis the counters live in memory, one set per process.
    ...(redis ? { redis, nameSpace: "rl:", skipOnError: true } : {}), // Redis down: serve rather than reject everything
    keyGenerator: (request) => (request.tenant ? `u:${request.tenant.userId}` : `ip:${request.ip}`),
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      error: "RATE_LIMITED",
      message: `Too many requests; retry in ${context.after}`,
    }),
  });

  await app.register(
    healthRoutes({ db, redis, storage, embeddingDim: env.EMBEDDING_DIM, llm: { name: llm.name, configured: llm.configured } }),
  );
  await app.register(authRoutes({ env, db, redis }));
  await app.register(adminRoutes({ env, db }), { prefix: "/v1" });
  await app.register(
    documentRoutes({
      db,
      storage,
      queue,
      llm,
      isAdmin: (scope) => isAdminUser(env, db, scope),
      config: {
        embeddingDim: env.EMBEDDING_DIM,
        uploadMaxBytes: env.UPLOAD_MAX_BYTES,
        chatTopK: env.CHAT_TOP_K,
        chatMaxTokens: env.CHAT_MAX_TOKENS,
        rateLimitChat: env.RATE_LIMIT_CHAT_MAX,
        rateLimitUpload: env.RATE_LIMIT_UPLOAD_MAX,
        chunkChars: env.INGEST_CHUNK_CHARS,
        dailyEmbeddingTokens: env.DAILY_EMBEDDING_TOKEN_CAP,
        dailyGenerationTokens: env.DAILY_GENERATION_TOKEN_CAP,
      },
    }),
    { prefix: "/v1" },
  );

  return app;
}
