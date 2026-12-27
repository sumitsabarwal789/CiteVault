import { z } from "zod";
import { LlmError } from "../../lib/errors.js";
import { assertDimensions, postJson, readLines, withTimeout } from "./http.js";
import type { ChatChunk, EmbedResult, LlmProvider, StreamChatParams } from "./provider.js";

export interface CloudConfig {
  baseUrl: string;
  apiKey: string;
  chatModel: string;
  embedModel: string;
  embeddingDim: number;
  /** Send `dimensions` in embedding requests (OpenAI text-embedding-3 supports it; some providers reject it). */
  sendDimensions: boolean;
  /** Sent as `reasoning_effort` when set. Thinking counts towards max_tokens, so high effort can cut answers short. */
  reasoningEffort?: string | undefined;
  timeoutMs: number;
}

const embeddingsResponse = z.object({
  // Google leaves out an index of 0.
  data: z.array(z.object({ index: z.number().int().default(0), embedding: z.array(z.number()) })),
  model: z.string(),
  usage: z.object({ prompt_tokens: z.number() }).partial().optional(),
});

const streamEvent = z.object({
  choices: z
    .array(
      z.object({
        delta: z.object({ content: z.string().nullish() }).partial().optional(),
        finish_reason: z.string().nullish(),
      }),
    )
    .default([]),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).nullish(),
});

/** Max inputs per embeddings request, to stay within common provider limits. */
const EMBED_BATCH = 96;

/**
 * Default production adapter for any OpenAI-compatible API
 * (POST {baseUrl}/embeddings and {baseUrl}/chat/completions with SSE streaming).
 */
export class CloudProvider implements LlmProvider {
  readonly name = "cloud" as const;
  readonly chatModel: string;
  readonly embedModel: string;
  readonly #cfg: CloudConfig;

  constructor(cfg: CloudConfig) {
    if (!cfg.apiKey) throw new LlmError("CLOUD_LLM_API_KEY is not set", "cloud");
    this.#cfg = { ...cfg, baseUrl: cfg.baseUrl.replace(/\/+$/, "") };
    this.chatModel = cfg.chatModel;
    this.embedModel = cfg.embedModel;
  }

  #headers(): Record<string, string> {
    return { authorization: `Bearer ${this.#cfg.apiKey}` };
  }

  async embed(texts: string[], options: { signal?: AbortSignal } = {}): Promise<EmbedResult> {
    if (texts.length === 0) return { embeddings: [], model: this.embedModel, usage: null };
    const all: number[][] = [];
    let promptTokens = 0;
    let model = this.embedModel;

    for (let i = 0; i < texts.length; i += EMBED_BATCH) {
      const batch = texts.slice(i, i + EMBED_BATCH);
      const res = await postJson(
        "cloud",
        `${this.#cfg.baseUrl}/embeddings`,
        { model: this.embedModel, input: batch, ...(this.#cfg.sendDimensions ? { dimensions: this.#cfg.embeddingDim } : {}) },
        { headers: this.#headers(), signal: withTimeout(this.#cfg.timeoutMs, options.signal) },
      );
      const parsed = embeddingsResponse.safeParse(await res.json());
      if (!parsed.success) throw new LlmError("cloud embeddings response had an unexpected shape", "cloud");
      const ordered = [...parsed.data.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
      assertDimensions("cloud", ordered, this.#cfg.embeddingDim, batch.length);
      all.push(...ordered);
      promptTokens += parsed.data.usage?.prompt_tokens ?? 0;
      model = parsed.data.model;
    }
    return { embeddings: all, model, usage: { promptTokens, completionTokens: 0 } };
  }

  async *streamChat(params: StreamChatParams): AsyncGenerator<ChatChunk> {
    const res = await postJson(
      "cloud",
      `${this.#cfg.baseUrl}/chat/completions`,
      {
        model: params.model ?? this.chatModel,
        messages: params.messages,
        temperature: params.temperature,
        max_tokens: params.maxTokens,
        ...(this.#cfg.reasoningEffort ? { reasoning_effort: this.#cfg.reasoningEffort } : {}),
        stream: true,
        stream_options: { include_usage: true },
      },
      { headers: this.#headers(), signal: withTimeout(this.#cfg.timeoutMs, params.signal) },
    );
    if (!res.body) throw new LlmError("cloud chat response had no body", "cloud");

    let usage: ChatChunk & { type: "done" } = { type: "done", usage: null, finishReason: null };
    for await (const line of readLines(res.body)) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") break;
      let json: unknown;
      try {
        json = JSON.parse(data);
      } catch {
        throw new LlmError("cloud stream sent malformed JSON", "cloud");
      }
      const evt = streamEvent.safeParse(json);
      if (!evt.success) continue; // tolerate unknown event kinds
      for (const choice of evt.data.choices) {
        const text = choice.delta?.content;
        if (text) yield { type: "delta", text };
        if (choice.finish_reason) usage = { ...usage, finishReason: choice.finish_reason };
      }
      if (evt.data.usage) {
        usage = {
          ...usage,
          usage: { promptTokens: evt.data.usage.prompt_tokens, completionTokens: evt.data.usage.completion_tokens },
        };
      }
    }
    yield usage;
  }
}
