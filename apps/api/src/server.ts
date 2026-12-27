import { loadEnv } from "./config/env.js";
import { buildApp } from "./app.js";
import { assertEmbeddingDim } from "./db/capabilities.js";
import { createPool } from "./db/pool.js";
import { createStorage } from "./services/storage/index.js";

async function main() {
  const env = loadEnv();

  // Fail fast on schema/config drift and unreachable storage.
  const db = createPool(env.DATABASE_URL);
  const caps = await assertEmbeddingDim(db, env.EMBEDDING_DIM);
  const storage = createStorage(env, db);
  await storage.init();

  const app = await buildApp(env, { db, storage });
  app.addHook("onClose", async () => {
    await db.end();
  });
  app.log.info({ pgvector: caps.pgvectorVersion, iterativeScan: caps.iterativeScan, storage: storage.driver }, "startup checks passed");

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "shutting down");
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, "error during shutdown");
      process.exit(1);
    }
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ host: env.HOST, port: env.PORT });
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
