import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPool, type Db } from "../src/db/pool.js";
import { failInterruptedDocuments } from "../src/repositories/documents.js";
import { IngestPermanentError } from "../src/services/ingest/errors.js";
import { createInlineQueue } from "../src/services/ingest/inline.js";
import { PostgresStorage } from "../src/services/storage/postgres.js";
import { vercelEnv } from "../src/vercel.js";
import { createUser, FakeQueue, testEnv } from "./helpers.js";

const job = { userId: "u", docId: "d" };

describe("vercelEnv", () => {
  const base = {
    DATABASE_URL: "postgres://u:p@db.example.com/x",
    AUTH_JWT_SECRET: "x".repeat(40),
    ADMIN_EMAIL: "me@example.com",
    CLOUD_LLM_API_KEY: "k",
    VERCEL_PROJECT_PRODUCTION_URL: "citevault.vercel.app",
    VERCEL_URL: "citevault-abc.vercel.app",
  };

  it("needs only the database, a secret, an email and a model key", () => {
    const env = loadEnv(vercelEnv(base));
    expect(env).toMatchObject({
      NODE_ENV: "production",
      WEB_ORIGIN: "https://citevault.vercel.app",
      API_PUBLIC_URL: "https://citevault.vercel.app",
      STORAGE_DRIVER: "postgres",
      SIGNUPS: "admin",
      AUTH_COOKIE_SECURE: true,
    });
    expect(env.REDIS_URL).toBeUndefined();
  });

  it("ignores settings pasted from a local .env", () => {
    const env = loadEnv(
      vercelEnv({
        ...base,
        LLM_PROVIDER: "auto",
        REDIS_URL: "redis://localhost:6379",
        WEB_ORIGIN: "http://localhost:3000",
        STORAGE_DRIVER: "s3",
        S3_ENDPOINT: "http://localhost:8333",
        UPLOAD_MAX_BYTES: "",
      }),
    );
    expect(env).toMatchObject({
      LLM_PROVIDER: "cloud",
      STORAGE_DRIVER: "postgres",
      WEB_ORIGIN: "https://citevault.vercel.app",
      UPLOAD_MAX_BYTES: 4 * 1024 * 1024,
    });
    expect(env.REDIS_URL).toBeUndefined();
  });

  it("keeps real services", () => {
    const real = { REDIS_URL: "rediss://default:p@eu.upstash.io:6379", LLM_PROVIDER: "auto", OLLAMA_BASE_URL: "https://ollama.example.com/v1" };
    expect(vercelEnv({ ...base, ...real })).toMatchObject(real);
  });

  it("uses a preview's own address", () => {
    expect(vercelEnv({ ...base, VERCEL_ENV: "preview" }).WEB_ORIGIN).toBe("https://citevault-abc.vercel.app");
  });

  it("refuses to start without an admin, because nobody could sign up", () => {
    expect(() => loadEnv(vercelEnv({ ...base, ADMIN_EMAIL: "" }))).toThrow("ADMIN_EMAIL");
  });
});

describe("inline queue", () => {
  it("retries, and idle() waits for the last try", async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error("busy")).mockResolvedValue(undefined);
    const queue = createInlineQueue(run, [1, 1]);
    await queue.enqueue(job);
    await queue.idle();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("gives up after the last retry, and at once on files that can't be read", async () => {
    const failing = vi.fn().mockRejectedValue(new Error("down"));
    const unreadable = vi.fn().mockRejectedValue(new IngestPermanentError("no text"));
    for (const run of [failing, unreadable]) {
      const queue = createInlineQueue(run, [1, 1]);
      await queue.enqueue(job);
      await queue.idle();
    }
    expect(failing).toHaveBeenCalledTimes(3);
    expect(unreadable).toHaveBeenCalledTimes(1);
  });
});

describe("without Redis", () => {
  const adminEmail = `admin-${randomUUID()}@test.local`;
  let db: Db;
  let app: FastifyInstance;

  beforeAll(async () => {
    const env = testEnv({ REDIS_URL: "", STORAGE_DRIVER: "postgres", SIGNUPS: "admin", ADMIN_EMAIL: adminEmail, RATE_LIMIT_AUTH_MAX: "4" });
    db = createPool(env.DATABASE_URL);
    app = await buildApp(env, { db, queue: new FakeQueue() });
  });
  afterAll(async () => {
    await db.query("DELETE FROM users WHERE email = $1", [adminEmail]);
    await app.close();
    await db.end();
  });

  it("is healthy and leaves Redis out of the report", async () => {
    const res = await app.inject("/health");
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json().checks)).toEqual(["postgres", "storage"]);
  });

  it("lets only the admin sign up, and still limits attempts", async () => {
    const register = (email: string) => app.inject({ method: "POST", url: "/auth/register", payload: { email, password: "a-long-password-1" } });
    expect((await register("someone@test.local")).json()).toMatchObject({ error: "SIGNUPS_CLOSED" });
    expect((await register(adminEmail)).statusCode).toBe(201);
    const login = () => app.inject({ method: "POST", url: "/auth/login", payload: { email: adminEmail, password: "wrong-password" } });
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await login()).statusCode);
    expect(codes).toContain(401);
    expect(codes.at(-1)).toBe(429);
  });

  it("stores, replaces and deletes files", async () => {
    const storage = new PostgresStorage(db);
    const key = `users/test/${randomUUID()}`;
    await storage.put(key, Buffer.from([0, 255, 1]), "application/pdf");
    await storage.put(key, Buffer.from([0, 255, 2]), "application/pdf");
    expect(await storage.get(key)).toEqual(Buffer.from([0, 255, 2]));
    await storage.delete(key);
    await storage.delete(key);
    await expect(storage.get(key)).rejects.toThrow("not found");
  });

  it("fails documents that stopped halfway, but not recent ones", async () => {
    const userId = await createUser(db);
    const add = async (age: string) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO documents (user_id, title, mime_type, byte_size, status, updated_at)
           VALUES ($1, 't', 'text/plain', 1, 'processing', now() - $2::interval) RETURNING id`,
          [userId, age],
        )
      ).rows[0]!.id;
    const recent = await add("1 minute");
    const old = await add("11 minutes");
    await failInterruptedDocuments(db);
    const { rows } = await db.query("SELECT id, status FROM documents WHERE user_id = $1 ORDER BY status DESC", [userId]);
    expect(rows).toEqual([
      { id: recent, status: "processing" },
      { id: old, status: "failed" },
    ]);
    await db.query("DELETE FROM users WHERE id = $1", [userId]);
  });
});
