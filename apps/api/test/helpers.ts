import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SignJWT } from "jose";
import { loadEnv, type Env } from "../src/config/env.js";
import type { Db } from "../src/db/pool.js";
import type { IngestJobData } from "../src/services/ingest/process.js";
import type { IngestQueue } from "../src/services/ingest/queue.js";
import type { ChatChunk, EmbedResult, LlmProvider, StreamChatParams } from "../src/services/llm/provider.js";
import { LocalStorage } from "../src/services/storage/local.js";

export function testEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    ...process.env,
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WEB_ORIGIN: "http://web.test",
    API_PUBLIC_URL: "http://api.test",
    RATE_LIMIT_MAX: "10000",
    RATE_LIMIT_CHAT_MAX: "10000",
    RATE_LIMIT_UPLOAD_MAX: "10000",
    RATE_LIMIT_AUTH_MAX: "10000",
    ...overrides,
  });
}

export function tempStorage(): LocalStorage {
  return new LocalStorage(mkdtempSync(path.join(tmpdir(), "citevault-test-")));
}

export async function createUser(db: Db): Promise<string> {
  const { rows } = await db.query<{ id: string }>("INSERT INTO users (email) VALUES ($1) RETURNING id", [
    `smoke-${randomUUID()}@test.local`,
  ]);
  const id = rows[0]?.id;
  if (!id) throw new Error("user insert failed");
  return id;
}

export function signToken(env: Env, sub: string, overrides: { secret?: string; exp?: string } = {}) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuer(env.AUTH_JWT_ISSUER)
    .setAudience(env.AUTH_JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(overrides.exp ?? "5m")
    .sign(new TextEncoder().encode(overrides.secret ?? env.AUTH_JWT_SECRET));
}

/** Deterministic vector with a spike at `hot`, for predictable cosine ranking. */
export function spikeVector(dim: number, hot: number): number[] {
  const v = new Array<number>(dim).fill(0.001);
  v[hot] = 1;
  return v;
}

/** Hashes words into buckets: texts sharing words get similar vectors. */
export function bagOfWordsVector(text: string, dim: number): number[] {
  const v = new Array<number>(dim).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    const h = createHash("sha1").update(word).digest().readUInt32BE(0);
    v[h % dim] = (v[h % dim] ?? 0) + 1;
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => (x === 0 ? 1e-6 : x / norm));
}

/** Offline LLM: bag-of-words embeddings and a scripted streamed reply. */
export class FakeLlm implements LlmProvider {
  readonly name = "cloud" as const;
  readonly chatModel = "fake-chat";
  readonly embedModel = "fake-embed";
  lastChat: StreamChatParams | null = null;
  constructor(
    private readonly dim: number,
    public reply: string = "Employees get twenty vacation days [1].",
  ) {}

  async embed(texts: string[]): Promise<EmbedResult> {
    return {
      embeddings: texts.map((t) => bagOfWordsVector(t, this.dim)),
      model: this.embedModel,
      usage: { promptTokens: texts.join(" ").length, completionTokens: 0 },
    };
  }

  async *streamChat(params: StreamChatParams): AsyncGenerator<ChatChunk> {
    this.lastChat = params;
    for (const piece of this.reply.match(/.{1,8}/gs) ?? []) yield { type: "delta", text: piece };
    yield { type: "done", finishReason: "stop", usage: { promptTokens: 100, completionTokens: 10 } };
  }
}

export class FakeQueue implements IngestQueue {
  jobs: IngestJobData[] = [];
  async enqueue(data: IngestJobData) {
    this.jobs.push(data);
  }
  async close() {}
}

/** Builds a multipart/form-data body for app.inject. */
export function multipart(fields: Record<string, string>, file?: { name: string; content: Buffer | string; type?: string }) {
  const boundary = `----citevault${randomUUID()}`;
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type ?? "application/octet-stream"}\r\n\r\n`,
      ),
      Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content),
      Buffer.from("\r\n"),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

/** Parses an SSE body into events. */
export function parseSse(body: string): { event: string; data: unknown }[] {
  return body
    .split("\n\n")
    .filter((b) => b.trim())
    .map((block) => {
      const event = /^event: (.+)$/m.exec(block)?.[1] ?? "message";
      const data = /^data: (.+)$/m.exec(block)?.[1];
      return { event, data: data ? JSON.parse(data) : null };
    });
}
