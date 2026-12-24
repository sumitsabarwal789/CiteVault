import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import type { Env } from "../src/config/env.js";
import { runMigrations } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { createTenantScope } from "../src/lib/tenant.js";
import { insertChunks } from "../src/repositories/chunks.js";
import { createDocument, getDocument, listDocuments } from "../src/repositories/documents.js";
import { hybridSearch } from "../src/services/retrieval/hybridSearch.js";
import { createUser, FakeQueue, signToken, spikeVector, tempStorage, testEnv } from "./helpers.js";

let env: Env;
let db: Db;
let app: FastifyInstance;
let userA: string;
let userB: string;
let docA: string;

beforeAll(async () => {
  env = testEnv();
  await runMigrations(env.DATABASE_URL);
  // Idempotent: a second run applies nothing.
  const second = await runMigrations(env.DATABASE_URL);
  expect(second.applied).toEqual([]);

  db = createPool(env.DATABASE_URL);
  app = await buildApp(env, { db, storage: tempStorage(), queue: new FakeQueue() });
  await app.ready();

  userA = await createUser(db);
  userB = await createUser(db);
  const doc = await createDocument(db, createTenantScope(userA), {
    title: "Smoke test handbook",
    mimeType: "application/pdf",
    byteSize: 1234,
  });
  docA = doc.id;

  await insertChunks(
    db,
    createTenantScope(userA),
    docA,
    [
      { chunkIndex: 0, content: "Employees accrue twenty vacation days per year.", embedding: spikeVector(env.EMBEDDING_DIM, 0) },
      { chunkIndex: 1, content: "The office is closed on public holidays.", embedding: spikeVector(env.EMBEDDING_DIM, 1) },
      { chunkIndex: 2, content: "Expense reports are due within thirty days.", embedding: spikeVector(env.EMBEDDING_DIM, 2) },
    ],
    env.EMBEDDING_DIM,
  );
});

afterAll(async () => {
  if (db) await db.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[userA, userB].filter(Boolean)]);
  await app?.close();
  await db?.end();
});

describe("health", () => {
  it("reports postgres and redis healthy", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe("ok");
    expect(body.checks.postgres.status).toBe("ok");
    expect(body.checks.redis.status).toBe("ok");
    expect(body.checks.storage.status).toBe("ok");
    expect(body.checks.postgres.detail.embeddingDim).toBe(env.EMBEDDING_DIM);
  });

  it("liveness needs no auth", async () => {
    const res = await app.inject({ method: "GET", url: "/health/live" });
    expect(res.statusCode).toBe(200);
  });
});

describe("auth guardrails", () => {
  it("rejects protected routes without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/documents" });
    expect(res.statusCode).toBe(401);
  });

  it("rejects unknown routes without a token (deny by default)", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/does-not-exist" });
    expect(res.statusCode).toBe(401);
  });

  it("rejects a token signed with the wrong secret", async () => {
    const token = await signToken(env, userA, { secret: "x".repeat(40) });
    const res = await app.inject({ method: "GET", url: "/v1/documents", headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(401);
  });

  it("rejects an expired token", async () => {
    const token = await signToken(env, userA, { exp: "-1m" });
    const res = await app.inject({ method: "GET", url: "/v1/documents", headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(401);
  });

  it("rejects a valid token for a user that does not exist", async () => {
    const token = await signToken(env, "00000000-0000-4000-8000-000000000000");
    const res = await app.inject({ method: "GET", url: "/v1/documents", headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(401);
  });

  it("rejects a non-UUID subject", async () => {
    const token = await signToken(env, "not-a-uuid");
    const res = await app.inject({ method: "GET", url: "/v1/documents", headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(401);
  });
});

describe("tenant isolation", () => {
  it("owner can list and fetch their document", async () => {
    const token = await signToken(env, userA);
    const list = await app.inject({ method: "GET", url: "/v1/documents", headers: { authorization: `Bearer ${token}` } });
    expect(list.statusCode).toBe(200);
    expect(list.json().items.map((d: { id: string }) => d.id)).toContain(docA);

    const one = await app.inject({ method: "GET", url: `/v1/documents/${docA}`, headers: { authorization: `Bearer ${token}` } });
    expect(one.statusCode).toBe(200);
    expect(one.json().id).toBe(docA);
  });

  it("another user gets 404 for the document and an empty list", async () => {
    const token = await signToken(env, userB);
    const one = await app.inject({ method: "GET", url: `/v1/documents/${docA}`, headers: { authorization: `Bearer ${token}` } });
    expect(one.statusCode).toBe(404);

    const list = await app.inject({ method: "GET", url: "/v1/documents", headers: { authorization: `Bearer ${token}` } });
    expect(list.json().items).toEqual([]);
  });

  it("validates path params", async () => {
    const token = await signToken(env, userA);
    const res = await app.inject({ method: "GET", url: "/v1/documents/nope", headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(400);
  });

  it("repository helpers are scoped", async () => {
    expect(await getDocument(db, createTenantScope(userB), docA)).toBeNull();
    expect(await listDocuments(db, createTenantScope(userB), { limit: 10 })).toEqual([]);
  });

  it("chunks cannot be written to another user's document", async () => {
    await expect(
      insertChunks(db, createTenantScope(userB), docA, [{ chunkIndex: 99, content: "intrusion" }], env.EMBEDDING_DIM),
    ).rejects.toThrow(/not found/i);
  });

  it("schema rejects a chunk whose user_id differs from its document's", async () => {
    await expect(
      db.query("INSERT INTO document_chunks (doc_id, user_id, chunk_index, content) VALUES ($1, $2, 50, 'x')", [docA, userB]),
    ).rejects.toThrow(/foreign key/i);
  });
});

describe("hybridSearch", () => {
  it("fuses lexical and semantic ranks for the owner", async () => {
    const hits = await hybridSearch(
      db,
      createTenantScope(userA),
      { docId: docA, queryText: "vacation days", queryEmbedding: spikeVector(env.EMBEDDING_DIM, 0), limit: 3 },
      env.EMBEDDING_DIM,
    );
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.chunkIndex).toBe(0);
    expect(hits[0]?.semanticRank).toBe(1);
    expect(hits[0]?.lexicalRank).toBe(1);
  });

  it("returns nothing for another user's document", async () => {
    const hits = await hybridSearch(
      db,
      createTenantScope(userB),
      { docId: docA, queryText: "vacation", queryEmbedding: spikeVector(env.EMBEDDING_DIM, 0) },
      env.EMBEDDING_DIM,
    );
    expect(hits).toEqual([]);
  });

  it("treats query text as data, not SQL", async () => {
    const hits = await hybridSearch(
      db,
      createTenantScope(userA),
      { docId: docA, queryText: "'; DROP TABLE documents; --", queryEmbedding: spikeVector(env.EMBEDDING_DIM, 2) },
      env.EMBEDDING_DIM,
    );
    expect(hits[0]?.chunkIndex).toBe(2);
    const { rowCount } = await db.query("SELECT 1 FROM documents WHERE id = $1", [docA]);
    expect(rowCount).toBe(1);
  });

  it("rejects an embedding of the wrong width", async () => {
    await expect(
      hybridSearch(db, createTenantScope(userA), { docId: docA, queryText: "x", queryEmbedding: [1, 2, 3] }, env.EMBEDDING_DIM),
    ).rejects.toThrow(/dimensions/);
  });
});
