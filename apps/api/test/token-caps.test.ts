import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import type { Env } from "../src/config/env.js";
import { runMigrations } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { createTenantScope } from "../src/lib/tenant.js";
import { insertChunks } from "../src/repositories/chunks.js";
import { createDocument, getDocument, setDocumentStatus, setDocumentStorageKey } from "../src/repositories/documents.js";
import { reserveTokens, TokenCapError, type BudgetKind } from "../src/repositories/tokenBudgets.js";
import { answerQuestion } from "../src/services/chat/answer.js";
import { processIngestJob } from "../src/services/ingest/process.js";
import { bagOfWordsVector, createUser, FakeLlm, FakeQueue, multipart, parseSse, signToken, tempStorage, testEnv } from "./helpers.js";

const TEXT = "Employees accrue twenty vacation days per year.";
const GENERATION_CAP = 10_000;
const EMBEDDING_CAP = 1_000;

class CountingLlm extends FakeLlm {
  embeds = 0;
  chats = 0;
  override async embed(texts: string[]) {
    this.embeds++;
    return super.embed(texts);
  }
  override async *streamChat(params: Parameters<FakeLlm["streamChat"]>[0]) {
    this.chats++;
    yield* super.streamChat(params);
  }
}

let env: Env;
let db: Db;
let app: FastifyInstance;
let llm: CountingLlm;
const storage = tempStorage();
const users: string[] = [];
let user: string;
let token: string;
let docId: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const ask = () =>
  app.inject({ method: "POST", url: `/v1/documents/${docId}/chat`, headers: auth(token), payload: { question: "How many vacation days?" } });
const search = () =>
  app.inject({ method: "POST", url: `/v1/documents/${docId}/search`, headers: auth(token), payload: { query: "vacation days" } });
const spent = async (kind: BudgetKind) => {
  const { rows } = await db.query<{ tokens: number }>("SELECT tokens::int AS tokens FROM token_budgets WHERE user_id = $1 AND kind = $2", [user, kind]);
  return rows[0]?.tokens ?? 0;
};
const fill = (kind: BudgetKind, tokens: number) => reserveTokens(db, createTenantScope(user), kind, tokens, tokens);

beforeAll(async () => {
  env = testEnv({ DAILY_GENERATION_TOKEN_CAP: String(GENERATION_CAP), DAILY_EMBEDDING_TOKEN_CAP: String(EMBEDDING_CAP) });
  await runMigrations(env.DATABASE_URL);
  db = createPool(env.DATABASE_URL);
  await storage.init();
  llm = new CountingLlm(env.EMBEDDING_DIM);
  app = await buildApp(env, { db, storage, queue: new FakeQueue(), llm });
  await app.ready();
});

beforeEach(async () => {
  user = await createUser(db);
  users.push(user);
  token = await signToken(env, user);
  const scope = createTenantScope(user);
  docId = (await createDocument(db, scope, { title: "Handbook", mimeType: "text/plain", byteSize: TEXT.length })).id;
  await insertChunks(db, scope, docId, [{ chunkIndex: 0, content: TEXT, embedding: bagOfWordsVector(TEXT, env.EMBEDDING_DIM) }], env.EMBEDDING_DIM);
  await setDocumentStatus(db, scope, docId, "ready");
  llm.embeds = 0;
  llm.chats = 0;
});

afterAll(async () => {
  await db?.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [users]);
  await app?.close();
  await db?.end();
});

describe("reservations", () => {
  it("lets only as many parallel requests through as the cap allows", async () => {
    const scope = createTenantScope(user);
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => reserveTokens(db, scope, "generation", 100, 350)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(TokenCapError);
    expect(await spent("generation")).toBe(300);
  });

  it("starts fresh each day and keeps users and kinds separate", async () => {
    await fill("generation", 100);
    await expect(reserveTokens(db, createTenantScope(user), "generation", 1, 100)).rejects.toThrow(TokenCapError);
    await reserveTokens(db, createTenantScope(user), "embedding", 1, 100);
    const other = await createUser(db);
    users.push(other);
    await reserveTokens(db, createTenantScope(other), "generation", 100, 100);
    await db.query("UPDATE token_budgets SET day = day - 1 WHERE user_id = $1", [user]);
    await reserveTokens(db, createTenantScope(user), "generation", 100, 100);
  });
});

describe("chat", () => {
  it("charges what the model reported, not the estimate", async () => {
    const res = await ask();
    expect(parseSse(res.body).at(-1)?.event).toBe("done");
    expect(await spent("generation")).toBe(110); // FakeLlm reports 100 + 10
    expect(await spent("embedding")).toBe("How many vacation days?".length);
  });

  it("returns 429 before calling any model once the generation cap is reached", async () => {
    await fill("generation", GENERATION_CAP);
    const res = await ask();
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toBe("DAILY_TOKEN_CAP");
    expect([llm.embeds, llm.chats]).toEqual([0, 0]);
  });

  it("gives back the generation reservation when the embedding cap blocks the request", async () => {
    await fill("embedding", EMBEDDING_CAP);
    expect((await ask()).statusCode).toBe(429);
    expect(await spent("generation")).toBe(0);
    expect(llm.embeds).toBe(0);
  });

  it("still charges for an answer the client stops reading", async () => {
    const scope = createTenantScope(user);
    const abort = new AbortController();
    const events = answerQuestion(db, scope, llm, {
      docId,
      docTitle: "Handbook",
      question: "How many vacation days?",
      history: [],
      topK: 3,
      maxTokens: 100,
      embeddingDim: env.EMBEDDING_DIM,
      budget: {
        embedding: await reserveTokens(db, scope, "embedding", 10, EMBEDDING_CAP),
        generation: await reserveTokens(db, scope, "generation", 5_000, GENERATION_CAP),
      },
      signal: abort.signal,
    });
    for await (const evt of events) {
      if (evt.type === "delta") {
        abort.abort();
        break;
      }
    }
    const charged = await spent("generation");
    expect(charged).toBeGreaterThan(100);
    expect(charged).toBeLessThan(5_000);
    const { rows } = await db.query("SELECT prompt_tokens FROM usage_logs WHERE user_id = $1 AND operation = 'chat'", [user]);
    expect(rows[0].prompt_tokens).toBeGreaterThan(0);
  });
});

describe("search", () => {
  it("logs and charges the query embedding", async () => {
    expect((await search()).statusCode).toBe(200);
    expect(await spent("embedding")).toBe("vacation days".length);
    const { rows } = await db.query("SELECT prompt_tokens FROM usage_logs WHERE user_id = $1 AND operation = 'search'", [user]);
    expect(rows).toEqual([{ prompt_tokens: "vacation days".length }]);
  });

  it("returns 429 without embedding once the cap is reached", async () => {
    await fill("embedding", EMBEDDING_CAP);
    expect((await search()).statusCode).toBe(429);
    expect(llm.embeds).toBe(0);
  });

  it("has its own per-minute limit", async () => {
    const limited = await buildApp(testEnv({ RATE_LIMIT_CHAT_MAX: "2" }), { db, storage, queue: new FakeQueue(), llm });
    const codes: number[] = [];
    for (let i = 0; i < 3; i++) {
      codes.push((await limited.inject({ method: "POST", url: `/v1/documents/${docId}/search`, headers: auth(token), payload: { query: "days" } })).statusCode);
    }
    await limited.close();
    expect(codes).toEqual([200, 200, 429]);
    expect(llm.embeds).toBe(2);
  });
});

describe("documents", () => {
  const ingest = async (cap: number) => {
    const scope = createTenantScope(user);
    const key = `users/${user}/documents/${docId}/source`;
    await storage.put(key, Buffer.from(TEXT), "text/plain");
    await setDocumentStorageKey(db, scope, docId, key);
    const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
    const config = { chunkChars: 400, chunkOverlap: 0, embedBatch: 2, embeddingDim: env.EMBEDDING_DIM, dailyEmbeddingTokens: cap };
    return processIngestJob({ db, storage, llm: () => llm, log, config }, { userId: user, docId });
  };

  it("refuses an upload once the embedding cap is reached", async () => {
    await fill("embedding", EMBEDDING_CAP);
    const body = multipart({}, { name: "a.txt", content: TEXT });
    const res = await app.inject({ method: "POST", url: "/v1/documents", payload: body.payload, headers: { ...body.headers, ...auth(token) } });
    expect(res.statusCode).toBe(429);
  });

  it("charges ingestion", async () => {
    await ingest(EMBEDDING_CAP);
    expect(await spent("embedding")).toBe(TEXT.length);
  });

  it("fails a document that doesn't fit, with a reason, before embedding it", async () => {
    await expect(ingest(5)).rejects.toThrow(/too large for the daily/);
    await fill("embedding", EMBEDDING_CAP);
    await expect(ingest(EMBEDDING_CAP)).rejects.toThrow(/limit reached/);
    expect((await getDocument(db, createTenantScope(user), docId))?.error).toMatch(/limit reached/);
    expect(llm.embeds).toBe(0);
  });
});

describe("identity", () => {
  it("ignores a user_id supplied by the client", async () => {
    const other = await createUser(db);
    users.push(other);
    const t = await signToken(env, other);
    const list = await app.inject({ method: "GET", url: `/v1/documents?user_id=${user}&userId=${user}`, headers: auth(t) });
    expect(list.json().items).toEqual([]);
    const one = await app.inject({ method: "GET", url: `/v1/documents/${docId}?user_id=${user}`, headers: auth(t) });
    expect(one.statusCode).toBe(404);
  });
});
