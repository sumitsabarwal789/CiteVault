import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Queue, Worker } from "bullmq";
import type { Env } from "../src/config/env.js";
import { runMigrations } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { createTenantScope } from "../src/lib/tenant.js";
import { createDocument, getDocument, setDocumentStorageKey } from "../src/repositories/documents.js";
import { processIngestJob, type IngestJobData } from "../src/services/ingest/process.js";
import { createIngestQueue } from "../src/services/ingest/queue.js";
import { documentSourceKey } from "../src/services/storage/keys.js";
import { S3Storage } from "../src/services/storage/s3.js";
import { createUser, FakeLlm, tempStorage, testEnv } from "./helpers.js";

let env: Env;
let db: Db;

beforeAll(async () => {
  env = testEnv();
  await runMigrations(env.DATABASE_URL);
  db = createPool(env.DATABASE_URL);
});
afterAll(async () => {
  await db?.end();
});

describe.skipIf(!process.env.S3_ENDPOINT)("S3 storage (S3_ENDPOINT set)", () => {
  it("auto-creates the bucket, round-trips an object and deletes idempotently", async () => {
    const s3 = new S3Storage({
      bucket: `citevault-test-${randomUUID().slice(0, 8)}`,
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: true,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      autoCreateBucket: true,
    });
    await s3.init();
    await s3.ping();
    await s3.put("users/u/documents/d/source", Buffer.from("hello s3"), "text/plain");
    expect((await s3.get("users/u/documents/d/source")).toString()).toBe("hello s3");
    await s3.delete("users/u/documents/d/source");
    await s3.delete("users/u/documents/d/source");
    await expect(s3.get("users/u/documents/d/source")).rejects.toThrow();
    s3.destroy();
  });

  it("rejects wrong credentials", async () => {
    const s3 = new S3Storage({
      bucket: env.S3_BUCKET,
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: true,
      accessKeyId: env.S3_ACCESS_KEY_ID ?? "x",
      secretAccessKey: "definitely-wrong-secret",
      autoCreateBucket: false,
    });
    await expect(s3.put("k", Buffer.from("x"), "text/plain")).rejects.toThrow();
    s3.destroy();
  });
});

describe("BullMQ ingest queue", () => {
  it("a job enqueued by the API is processed by a worker", async () => {
    const storage = tempStorage();
    await storage.init();
    const userId = await createUser(db);
    const scope = createTenantScope(userId);
    const doc = await createDocument(db, scope, { title: "Q", mimeType: "text/plain", byteSize: 20 });
    const key = documentSourceKey(scope, doc.id);
    await storage.put(key, Buffer.from("Queued document text."), "text/plain");
    await setDocumentStorageKey(db, scope, doc.id, key);

    // Its own queue: a worker on the real one would take jobs for documents people have uploaded.
    const queueName = `test-ingest-${randomUUID()}`;
    const llm = new FakeLlm(env.EMBEDDING_DIM);
    const done = new Promise<void>((resolve, reject) => {
      const worker = new Worker<IngestJobData>(
        queueName,
        async (job) => {
          return processIngestJob(
            {
              db,
              storage,
              llm: () => llm,
              log: { info: () => undefined, warn: () => undefined, error: () => undefined },
              config: { chunkChars: 500, chunkOverlap: 0, embedBatch: 8, embeddingDim: env.EMBEDDING_DIM, dailyEmbeddingTokens: 1_000_000 },
            },
            job.data,
          );
        },
        { connection: { url: env.REDIS_URL!, maxRetriesPerRequest: null } },
      );
      worker.on("completed", (job) => {
        if (job.data.docId === doc.id) void worker.close().then(resolve);
      });
      worker.on("failed", (job, err) => {
        if (job?.data.docId === doc.id) void worker.close().then(() => reject(err));
      });
    });

    const queue = createIngestQueue(env.REDIS_URL!, queueName);
    await queue.enqueue({ userId, docId: doc.id });
    await done;
    await queue.close();
    const leftovers = new Queue(queueName, { connection: { url: env.REDIS_URL!, maxRetriesPerRequest: null } });
    await leftovers.obliterate({ force: true });
    await leftovers.close();

    expect((await getDocument(db, scope, doc.id))?.status).toBe("ready");
    await db.query("DELETE FROM users WHERE id = $1", [userId]);
  }, 30_000);
});
