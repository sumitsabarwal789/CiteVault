import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { createTenantScope } from "../src/lib/tenant.js";
import { createDocument } from "../src/repositories/documents.js";
import { logUsage } from "../src/repositories/usage.js";
import { createUser, FakeQueue, signToken, tempStorage, testEnv } from "./helpers.js";

const adminEmail = `admin-${randomUUID()}@test.local`;
// Port 9 refuses connections, so the Ollama check never depends on this machine.
const env = testEnv({ ADMIN_EMAIL: adminEmail.toUpperCase(), LLM_PROVIDER: "ollama", OLLAMA_BASE_URL: "http://127.0.0.1:9" });
let db: Db;
let app: FastifyInstance;
let admin: string;
let member: string;

const get = async (url: string, userId?: string, on = app) =>
  on.inject({ url, headers: userId ? { authorization: `Bearer ${await signToken(env, userId)}` } : {} });

beforeAll(async () => {
  await runMigrations(env.DATABASE_URL);
  db = createPool(env.DATABASE_URL);
  app = await buildApp(env, { db, storage: tempStorage(), queue: new FakeQueue() });
  admin = await createUser(db);
  await db.query("UPDATE users SET email = $2 WHERE id = $1", [admin, adminEmail]);
  member = await createUser(db);

  const scope = createTenantScope(member);
  const doc = await createDocument(db, scope, { title: "Broken", mimeType: "text/plain", byteSize: 1500 });
  await db.query("UPDATE documents SET status = 'failed', error = 'No text found' WHERE id = $1", [doc.id]);
  const chat = { operation: "chat", model: `model-${member}`, promptTokens: 100, completionTokens: 20, latencyMs: 400 } as const;
  await logUsage(db, scope, { ...chat, provider: "cloud" });
  await logUsage(db, scope, { ...chat, provider: "cloud", success: false });
  await logUsage(db, scope, { ...chat, provider: "cloud", success: false, metadata: { aborted: true } });
  await logUsage(db, scope, { ...chat, provider: "ollama" });
  await db.query(
    `INSERT INTO usage_logs (user_id, operation, provider, created_at) VALUES ($1, 'chat', 'cloud', now() - interval '20 days')`,
    [member],
  );
});

afterAll(async () => {
  await db?.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[admin, member].filter(Boolean)]);
  await app?.close();
  await db?.end();
});

describe("admin overview", () => {
  it("is refused to visitors and to other users", async () => {
    expect((await get("/v1/admin/overview")).statusCode).toBe(401);
    const res = await get("/v1/admin/overview", member);
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain(adminEmail);
  });

  it("is refused to everyone when ADMIN_EMAIL is empty", async () => {
    const closed = await buildApp(testEnv({ ADMIN_EMAIL: "" }), { db, storage: tempStorage(), queue: new FakeQueue() });
    expect((await get("/v1/admin/overview", admin, closed)).statusCode).toBe(403);
    await closed.close();
  });

  it("tells the web app who the admin is", async () => {
    expect((await get("/auth/me", admin)).json()).toMatchObject({ isAdmin: true });
    expect((await get("/auth/me", member)).json()).toMatchObject({ isAdmin: false });
  });

  it("reports each user, model and failed document", async () => {
    const body = (await get("/v1/admin/overview?days=7", admin)).json();
    expect(body.users.find((u: { id: string }) => u.id === member)).toMatchObject({ documents: 1, storageBytes: 1500, answers: 2, signIn: [] });
    expect(body.models.find((m: { provider: string; model: string }) => m.provider === "cloud" && m.model === `model-${member}`)).toMatchObject({
      requests: 3,
      failed: 1,
      promptTokens: 300,
      medianLatencyMs: 400,
    });
    expect(body.problems).toContainEqual(expect.objectContaining({ title: "Broken", error: "No text found", status: "failed" }));
    expect(body.llm).toEqual({ mode: "ollama", cloud: null, ollama: { status: "unreachable", missing: [] } });
  });

  it("covers the chosen period, one entry per day", async () => {
    const answers = (b: { users: { id: string; answers: number }[] }) => b.users.find((u) => u.id === member)?.answers;
    const week = (await get("/v1/admin/overview?days=7", admin)).json();
    const month = (await get("/v1/admin/overview", admin)).json();
    expect(week.daily).toHaveLength(7);
    expect(month.daily).toHaveLength(30);
    expect(week.daily.at(-1).day).toBe(new Date().toISOString().slice(0, 10));
    expect([answers(week), answers(month)]).toEqual([2, 3]);
    expect((await get("/v1/admin/overview?days=9999", admin)).statusCode).toBe(400);
  });

  it("never returns password hashes or document storage keys", async () => {
    const { body } = await get("/v1/admin/overview", admin);
    expect(body).not.toMatch(/scrypt|passwordHash|storageKey/);
  });
});
