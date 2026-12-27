import { afterEach, describe, expect, it, vi } from "vitest";
import { AutoProvider } from "../src/services/llm/auto.js";
import { CloudProvider } from "../src/services/llm/cloud.js";
import { OllamaProvider } from "../src/services/llm/ollama.js";
import type { ChatChunk, LlmProvider } from "../src/services/llm/provider.js";
import { LlmError } from "../src/lib/errors.js";

const DIM = 4;

function streamResponse(lines: string[]): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      // Split mid-line to exercise buffering across chunks.
      const all = lines.join("\n") + "\n";
      const mid = Math.floor(all.length / 2);
      controller.enqueue(enc.encode(all.slice(0, mid)));
      controller.enqueue(enc.encode(all.slice(mid)));
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
}

async function collect(it: AsyncIterable<ChatChunk>): Promise<ChatChunk[]> {
  const out: ChatChunk[] = [];
  for await (const c of it) out.push(c);
  return out;
}

const cloud = () =>
  new CloudProvider({
    baseUrl: "https://llm.test/v1/",
    apiKey: "test-key",
    chatModel: "chat-m",
    embedModel: "embed-m",
    embeddingDim: DIM,
    sendDimensions: true,
    timeoutMs: 1_000,
  });

const ollama = () =>
  new OllamaProvider({ baseUrl: "http://ollama.test", chatModel: "c", embedModel: "e", embeddingDim: DIM, sendDimensions: true, timeoutMs: 1_000 });

afterEach(() => vi.unstubAllGlobals());

describe("CloudProvider", () => {
  it("refuses to construct without an API key", () => {
    expect(
      () => new CloudProvider({ baseUrl: "https://x", apiKey: "", chatModel: "a", embedModel: "b", embeddingDim: DIM, sendDimensions: true, timeoutMs: 1 }),
    ).toThrow(LlmError);
  });

  it("embeds and restores input order", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        model: "embed-m",
        data: [
          { index: 1, embedding: [0, 1, 0, 0] },
          { index: 0, embedding: [1, 0, 0, 0] },
        ],
        usage: { prompt_tokens: 7 },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const res = await cloud().embed(["a", "b"]);
    expect(res.embeddings).toEqual([
      [1, 0, 0, 0],
      [0, 1, 0, 0],
    ]);
    expect(res.usage?.promptTokens).toBe(7);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://llm.test/v1/embeddings");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer test-key");
  });

  it("accepts Google's reply, which leaves out index 0 and usage", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ model: "m", data: [{ embedding: [1, 0, 0, 0] }, { index: 1, embedding: [0, 1, 0, 0] }] })));
    const res = await cloud().embed(["a", "b"]);
    expect(res.embeddings).toEqual([
      [1, 0, 0, 0],
      [0, 1, 0, 0],
    ]);
  });

  it("rejects embeddings with the wrong dimension", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ model: "m", data: [{ index: 0, embedding: [1, 2] }] })));
    await expect(cloud().embed(["a"])).rejects.toThrow(/dimensions/);
  });

  it("surfaces HTTP errors as LlmError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("rate limited", { status: 429 })));
    await expect(cloud().embed(["a"])).rejects.toMatchObject({ name: "LlmError", status: 429 });
  });

  it("parses an SSE chat stream with usage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        streamResponse([
          'data: {"choices":[{"delta":{"content":"Hel"}}]}',
          "",
          'data: {"choices":[{"delta":{"content":"lo"},"finish_reason":"stop"}]}',
          'data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2}}',
          "data: [DONE]",
        ]),
      ),
    );
    const chunks = await collect(cloud().streamChat({ messages: [{ role: "user", content: "hi" }] }));
    expect(chunks).toEqual([
      { type: "delta", text: "Hel" },
      { type: "delta", text: "lo" },
      { type: "done", finishReason: "stop", usage: { promptTokens: 3, completionTokens: 2 } },
    ]);
  });
});

describe("OllamaProvider", () => {
  it("parses an NDJSON chat stream", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        streamResponse([
          '{"message":{"content":"Hi"},"done":false}',
          '{"message":{"content":" there"},"done":false}',
          '{"done":true,"done_reason":"stop","prompt_eval_count":4,"eval_count":2}',
        ]),
      ),
    );
    const chunks = await collect(ollama().streamChat({ messages: [{ role: "user", content: "hi" }] }));
    expect(chunks.map((c) => (c.type === "delta" ? c.text : "|"))).toEqual(["Hi", " there", "|"]);
    expect(chunks.at(-1)).toMatchObject({ usage: { promptTokens: 4, completionTokens: 2 } });
  });

  it("errors when the stream ends without done", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => streamResponse(['{"message":{"content":"x"},"done":false}'])));
    await expect(collect(ollama().streamChat({ messages: [] }))).rejects.toThrow(/without a done event/);
  });

  it("rejects mismatched embedding dimensions", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ model: "e", embeddings: [[1, 2, 3]] })));
    await expect(ollama().embed(["a"])).rejects.toThrow(/schema expects 4/);
  });
});

describe("AutoProvider", () => {
  const done: ChatChunk = { type: "done", finishReason: "stop", usage: null };
  const fake = (name: "cloud" | "ollama", chat: LlmProvider["streamChat"]) => ({
    name,
    chatModel: `${name}-chat`,
    embedModel: `${name}-embed`,
    embed: vi.fn(async (texts: string[]) => ({ embeddings: texts.map(() => [1, 0, 0, 0]), model: `${name}-embed`, usage: null })),
    streamChat: vi.fn(chat),
  });
  const says = (text: string) =>
    async function* (): AsyncGenerator<ChatChunk> {
      yield { type: "delta", text };
      yield done;
    };
  const fails = (err: Error) =>
    // eslint-disable-next-line require-yield
    async function* (): AsyncGenerator<ChatChunk> {
      throw err;
    };
  const auto = (cloudChat: LlmProvider["streamChat"] | null, opts: { firstTokenTimeoutMs?: number; retryAfterMs?: number } = {}) => {
    const cloudFake = cloudChat && fake("cloud", cloudChat);
    const ollamaFake = fake("ollama", says("local"));
    const onFallback = vi.fn();
    const provider = new AutoProvider({ cloud: cloudFake, ollama: ollamaFake, firstTokenTimeoutMs: 1_000, retryAfterMs: 60_000, onFallback, ...opts });
    return { provider, cloud: cloudFake, ollama: ollamaFake, onFallback };
  };
  const text = (chunks: ChatChunk[]) => chunks.map((c) => (c.type === "delta" ? c.text : "")).join("");
  const local: ChatChunk[] = [{ type: "model", provider: "ollama", model: "ollama-chat" }, { type: "delta", text: "local" }, done];

  it("answers with the cloud model and says so", async () => {
    const { provider, ollama: o } = auto(says("remote"));
    expect(await collect(provider.streamChat({ messages: [] }))).toEqual([
      { type: "model", provider: "cloud", model: "cloud-chat" },
      { type: "delta", text: "remote" },
      done,
    ]);
    expect(o.streamChat).not.toHaveBeenCalled();
  });

  it("falls back when offline, over the limit, or given an empty answer", async () => {
    const empty = async function* (): AsyncGenerator<ChatChunk> {
      yield done;
    };
    for (const chat of [fails(new LlmError("fetch failed", "cloud")), fails(new LlmError("quota", "cloud", 429)), empty]) {
      const { provider, onFallback } = auto(chat);
      expect(await collect(provider.streamChat({ messages: [] }))).toEqual(local);
      expect(onFallback).toHaveBeenCalledOnce();
    }
  });

  it("falls back when the cloud takes too long to start", async () => {
    const { provider } = auto(
      // eslint-disable-next-line require-yield
      async function* (p) {
        await new Promise((_, reject) => p.signal?.addEventListener("abort", () => reject(p.signal?.reason)));
      },
      { firstTokenTimeoutMs: 20 },
    );
    expect(await collect(provider.streamChat({ messages: [] }))).toEqual(local);
  });

  it("doesn't switch models once an answer has started", async () => {
    const { provider, ollama: o } = auto(async function* () {
      yield { type: "delta", text: "half" };
      throw new LlmError("connection lost", "cloud");
    });
    await expect(collect(provider.streamChat({ messages: [] }))).rejects.toThrow("connection lost");
    expect(o.streamChat).not.toHaveBeenCalled();
  });

  it("doesn't start Ollama when the user has left", async () => {
    const { provider, ollama: o } = auto(fails(new Error("aborted")));
    await expect(collect(provider.streamChat({ messages: [], signal: AbortSignal.abort() }))).rejects.toThrow();
    expect(o.streamChat).not.toHaveBeenCalled();
  });

  it("skips the cloud for a while after a failure, then tries it again", async () => {
    const waiting = auto(fails(new Error("offline")));
    await collect(waiting.provider.streamChat({ messages: [] }));
    await collect(waiting.provider.streamChat({ messages: [] }));
    expect(waiting.cloud?.streamChat).toHaveBeenCalledOnce();

    const elapsed = auto(fails(new Error("offline")), { retryAfterMs: 0 });
    await collect(elapsed.provider.streamChat({ messages: [] }));
    await collect(elapsed.provider.streamChat({ messages: [] }));
    expect(elapsed.cloud?.streamChat).toHaveBeenCalledTimes(2);
  });

  it("works without a cloud key", async () => {
    expect(text(await collect(auto(null).provider.streamChat({ messages: [] })))).toBe("local");
  });

  it("always embeds with Ollama", async () => {
    const { provider, cloud: c } = auto(says("remote"));
    expect(await provider.embed(["a"])).toMatchObject({ provider: "ollama", model: "ollama-embed" });
    expect(c?.embed).not.toHaveBeenCalled();
  });
});

describe("dimensions parameter", () => {
  const bodyOf = (mock: ReturnType<typeof vi.fn>) => JSON.parse((mock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
  const okEmbed = () => Response.json({ model: "m", data: [{ index: 0, embedding: [1, 0, 0, 0] }] });

  it("cloud sends dimensions by default and omits it when disabled", async () => {
    const on = vi.fn(async () => okEmbed());
    vi.stubGlobal("fetch", on);
    await cloud().embed(["a"]);
    expect(bodyOf(on).dimensions).toBe(DIM);

    const off = vi.fn(async () => okEmbed());
    vi.stubGlobal("fetch", off);
    await new CloudProvider({ baseUrl: "https://llm.test/v1", apiKey: "k", chatModel: "c", embedModel: "e", embeddingDim: DIM, sendDimensions: false, timeoutMs: 1_000 }).embed(["a"]);
    expect(bodyOf(off)).not.toHaveProperty("dimensions");
  });

  it("ollama sends dimensions so larger models truncate to the schema width", async () => {
    const fetchMock = vi.fn(async () => Response.json({ model: "e", embeddings: [[1, 0, 0, 0]] }));
    vi.stubGlobal("fetch", fetchMock);
    await ollama().embed(["a"]);
    expect(bodyOf(fetchMock).dimensions).toBe(DIM);
  });
});
