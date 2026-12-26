import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import type { Env } from "../src/config/env.js";
import { runMigrations } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { createTenantScope } from "../src/lib/tenant.js";
import { countChunks } from "../src/repositories/chunks.js";
import { REFUSAL_TEXT } from "../src/services/chat/answer.js";
import { processIngestJob, type IngestDeps } from "../src/services/ingest/process.js";
import type { LocalStorage } from "../src/services/storage/local.js";
import { createUser, FakeLlm, FakeQueue, multipart, parseSse, signToken, tempStorage, testEnv } from "./helpers.js";
import { makePdf } from "./pdf.js";

const HANDBOOK = [
  "Full-time employees accrue twenty days of paid vacation per calendar year.",
  "Expense reports must be submitted within thirty days of the purchase date.",
  "Remote work is allowed up to three days per week with manager approval.",
].join("\n\n");

let env: Env;
let db: Db;
let app: FastifyInstance;
let storage: LocalStorage;
let queue: FakeQueue;
let llm: FakeLlm;
let ingestDeps: IngestDeps;
let userA: string;
let userB: string;
let tokenA: string;
let tokenB: string;

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

async function upload(token: string, name: string, content: Buffer | string, fields: Record<string, string> = {}) {
  const body = multipart(fields, { name, content });
  return app.inject({ method: "POST", url: "/v1/documents", payload: body.payload, headers: { ...body.headers, ...auth(token) } });
}

async function uploadAndIngest(token: string, userId: string, name: string, content: Buffer | string): Promise<string> {
  const res = await upload(token, name, content);
  expect(res.statusCode).toBe(202);
  const docId = res.json().id as string;
  await processIngestJob(ingestDeps, { userId, docId });
  return docId;
}

beforeAll(async () => {
  env = testEnv({ INGEST_CHUNK_CHARS: "400", INGEST_CHUNK_OVERLAP: "0" });
  await runMigrations(env.DATABASE_URL);
  db = createPool(env.DATABASE_URL);
  storage = tempStorage();
  await storage.init();
  queue = new FakeQueue();
  llm = new FakeLlm(env.EMBEDDING_DIM);
  app = await buildApp(env, { db, storage, queue, llm });
  await app.ready();
  ingestDeps = {
    db,
    storage,
    llm: () => llm,
    log: { info: () => undefined, warn: () => undefined, error: () => undefined },
    config: { chunkChars: 400, chunkOverlap: 0, embedBatch: 2, embeddingDim: env.EMBEDDING_DIM, dailyEmbeddingTokens: 1_000_000 },
  };
  userA = await createUser(db);
  userB = await createUser(db);
  tokenA = await signToken(env, userA);
  tokenB = await signToken(env, userB);
});

afterAll(async () => {
  if (db) await db.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[userA, userB].filter(Boolean)]);
  await app?.close();
  await db?.end();
});

describe("upload", () => {
  it("stores the file, creates a pending document and enqueues ingestion", async () => {
    const res = await upload(tokenA, "handbook.md", HANDBOOK, { title: "Handbook" });
    expect(res.statusCode).toBe(202);
    const doc = res.json();
    expect(doc).toMatchObject({ title: "Handbook", status: "pending", mimeType: "text/markdown" });
    expect(queue.jobs.at(-1)).toEqual({ userId: userA, docId: doc.id });
    const stored = await storage.get(`users/${userA}/documents/${doc.id}/source`);
    expect(stored.toString()).toBe(HANDBOOK);
  });

  it("rejects unsupported files", async () => {
    const res = await upload(tokenA, "image.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]));
    expect(res.statusCode).toBe(415);
  });

  it("rejects files over the size limit", async () => {
    const small = await buildApp(testEnv({ UPLOAD_MAX_BYTES: "100" }), { db, storage, queue: new FakeQueue(), llm });
    const body = multipart({}, { name: "big.txt", content: "a".repeat(500) });
    const res = await small.inject({ method: "POST", url: "/v1/documents", payload: body.payload, headers: { ...body.headers, ...auth(tokenA) } });
    await small.close();
    expect(res.statusCode).toBe(413);
  });

  it("requires a file", async () => {
    const body = multipart({ title: "x" });
    const res = await app.inject({ method: "POST", url: "/v1/documents", payload: body.payload, headers: { ...body.headers, ...auth(tokenA) } });
    expect(res.statusCode).toBe(400);
  });
});

describe("original file", () => {
  it("returns the uploaded bytes to the owner only", async () => {
    const pdf = makePdf(["Page one"]);
    const docId = (await upload(tokenA, "one.pdf", pdf)).json().id as string;
    const url = `/v1/documents/${docId}/file`;
    const res = await app.inject({ method: "GET", url, headers: auth(tokenA) });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["cache-control"]).toContain("no-store");
    expect(res.rawPayload.equals(pdf)).toBe(true);

    expect((await app.inject({ method: "GET", url, headers: auth(tokenB) })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
  });
});

describe("ingestion", () => {
  it("chunks, embeds and marks the document ready", async () => {
    const docId = await uploadAndIngest(tokenA, userA, "handbook.md", HANDBOOK);
    const doc = (await app.inject({ method: "GET", url: `/v1/documents/${docId}`, headers: auth(tokenA) })).json();
    expect(doc.status).toBe("ready");
    expect(await countChunks(db, createTenantScope(userA), docId)).toBeGreaterThan(0);
    const usage = await db.query("SELECT count(*)::int AS n FROM usage_logs WHERE doc_id = $1 AND operation = 'embed'", [docId]);
    expect(usage.rows[0].n).toBeGreaterThan(0);
  });

  it("re-ingesting replaces chunks rather than duplicating them", async () => {
    const docId = await uploadAndIngest(tokenA, userA, "handbook.md", HANDBOOK);
    const before = await countChunks(db, createTenantScope(userA), docId);
    await processIngestJob(ingestDeps, { userId: userA, docId });
    expect(await countChunks(db, createTenantScope(userA), docId)).toBe(before);
  });

  it("ingests a PDF with page numbers", async () => {
    const docId = await uploadAndIngest(tokenA, userA, "policy.pdf", makePdf(["Vacation policy page", "Expense policy page"]));
    const { rows } = await db.query("SELECT page_number FROM document_chunks WHERE doc_id = $1 ORDER BY chunk_index", [docId]);
    expect(rows.map((r) => r.page_number)).toEqual([1, 2]);
    const doc = (await app.inject({ method: "GET", url: `/v1/documents/${docId}`, headers: auth(tokenA) })).json();
    expect(doc.pageCount).toBe(2);
  });

  it("marks a document failed when it has no text", async () => {
    const res = await upload(tokenA, "blank.pdf", makePdf([""]));
    const docId = res.json().id;
    await expect(processIngestJob(ingestDeps, { userId: userA, docId })).rejects.toThrow(/No extractable text/);
    const doc = (await app.inject({ method: "GET", url: `/v1/documents/${docId}`, headers: auth(tokenA) })).json();
    expect(doc.status).toBe("failed");
    expect(doc.error).toMatch(/No extractable text/);
  });

  it("a job naming the wrong user does nothing", async () => {
    const res = await upload(tokenA, "x.txt", "private text");
    const docId = res.json().id;
    expect(await processIngestJob(ingestDeps, { userId: userB, docId })).toMatchObject({ status: "skipped" });
    const doc = (await app.inject({ method: "GET", url: `/v1/documents/${docId}`, headers: auth(tokenA) })).json();
    expect(doc.status).toBe("pending");
  });
});

describe("chat", () => {
  let docId: string;
  beforeAll(async () => {
    docId = await uploadAndIngest(tokenA, userA, "handbook.md", HANDBOOK);
  });

  const ask = (token: string, id: string, question: string) =>
    app.inject({ method: "POST", url: `/v1/documents/${id}/chat`, headers: auth(token), payload: { question } });

  it("streams sources, deltas and a done event with citations", async () => {
    llm.reply = "Employees accrue twenty vacation days [1].";
    const res = await ask(tokenA, docId, "How many vacation days do employees get?");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    const events = parseSse(res.body);
    expect(events[0]?.event).toBe("sources");
    const sources = (events[0]?.data as { sources: { n: number; content: string }[] }).sources;
    expect(sources[0]?.content).toContain("vacation");
    const text = events.filter((e) => e.event === "delta").map((e) => (e.data as { text: string }).text).join("");
    expect(text).toBe(llm.reply);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { citations: [1], refused: false } });

    // The model only saw retrieved excerpts, numbered, plus the question.
    const prompt = llm.lastChat?.messages.at(-1)?.content ?? "";
    expect(prompt).toContain("[1]");
    expect(prompt).toContain("Question: How many vacation days");

    const usage = await db.query("SELECT count(*)::int AS n FROM usage_logs WHERE doc_id = $1 AND operation = 'chat'", [docId]);
    expect(usage.rows[0].n).toBeGreaterThan(0);
  });

  it("reports a refusal without citations", async () => {
    llm.reply = REFUSAL_TEXT;
    const events = parseSse((await ask(tokenA, docId, "What is the parental leave policy?")).body);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { citations: [], refused: true } });
  });

  it("returns 404 for another user's document and 409 for one not ready", async () => {
    expect((await ask(tokenB, docId, "vacation?")).statusCode).toBe(404);
    const pending = (await upload(tokenA, "p.txt", "pending text")).json().id;
    expect((await ask(tokenA, pending, "anything?")).statusCode).toBe(409);
  });

  it("validates the question", async () => {
    expect((await ask(tokenA, docId, "   ")).statusCode).toBe(400);
  });
});

describe("delete", () => {
  it("removes the document, its chunks and its stored file; other users get 404", async () => {
    const docId = await uploadAndIngest(tokenA, userA, "d.txt", "delete me please");
    expect((await app.inject({ method: "DELETE", url: `/v1/documents/${docId}`, headers: auth(tokenB) })).statusCode).toBe(404);
    expect((await app.inject({ method: "DELETE", url: `/v1/documents/${docId}`, headers: auth(tokenA) })).statusCode).toBe(204);
    expect(await countChunks(db, createTenantScope(userA), docId)).toBe(0);
    await expect(storage.get(`users/${userA}/documents/${docId}/source`)).rejects.toThrow();
  });
});

describe("cookie sessions and CSRF", () => {
  const cookie = (token: string) => ({ cookie: `${env.AUTH_COOKIE_NAME}=${token}` });

  it("accepts the session cookie for reads", async () => {
    const res = await app.inject({ method: "GET", url: "/auth/me", headers: cookie(tokenA) });
    expect(res.statusCode).toBe(200);
    expect(res.json().id).toBe(userA);
  });

  it("rejects cookie-authenticated writes without a trusted Origin", async () => {
    const body = multipart({}, { name: "c.txt", content: "csrf" });
    const noOrigin = await app.inject({ method: "POST", url: "/v1/documents", payload: body.payload, headers: { ...body.headers, ...cookie(tokenA) } });
    expect(noOrigin.statusCode).toBe(403);
    const evil = await app.inject({
      method: "POST",
      url: "/v1/documents",
      payload: body.payload,
      headers: { ...body.headers, ...cookie(tokenA), origin: "https://evil.example" },
    });
    expect(evil.statusCode).toBe(403);
    const good = await app.inject({
      method: "POST",
      url: "/v1/documents",
      payload: body.payload,
      headers: { ...body.headers, ...cookie(tokenA), origin: env.WEB_ORIGIN },
    });
    expect(good.statusCode).toBe(202);
  });

  it("answers CORS preflight for the web origin only", async () => {
    const ok = await app.inject({
      method: "OPTIONS",
      url: "/v1/documents",
      headers: { origin: env.WEB_ORIGIN, "access-control-request-method": "POST" },
    });
    expect(ok.statusCode).toBe(204);
    expect(ok.headers["access-control-allow-origin"]).toBe(env.WEB_ORIGIN);
    expect(ok.headers["access-control-allow-credentials"]).toBe("true");
    const bad = await app.inject({
      method: "OPTIONS",
      url: "/v1/documents",
      headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
    });
    expect(bad.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("logout clears the cookie", async () => {
    const res = await app.inject({ method: "POST", url: "/auth/logout" });
    expect(res.statusCode).toBe(204);
    expect(String(res.headers["set-cookie"])).toMatch(new RegExp(`${env.AUTH_COOKIE_NAME}=;`));
  });
});

describe("rate limiting", () => {
  it("limits per user via Redis and returns 429", async () => {
    const limited = await buildApp(testEnv({ RATE_LIMIT_MAX: "3" }), { db, storage, queue: new FakeQueue(), llm });
    const user = await createUser(db);
    const token = await signToken(env, user);
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      codes.push((await limited.inject({ method: "GET", url: "/v1/documents", headers: auth(token) })).statusCode);
    }
    await limited.close();
    await db.query("DELETE FROM users WHERE id = $1", [user]);
    expect(codes.slice(0, 3)).toEqual([200, 200, 200]);
    expect(codes.slice(3)).toEqual([429, 429]);
  });
});
