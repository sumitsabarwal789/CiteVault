import { z } from "zod";
import { LlmError } from "../../lib/errors.js";
import { assertDimensions, postJson, readLines, withTimeout } from "./http.js";
import type { ChatChunk, EmbedResult, LlmProvider, StreamChatParams } from "./provider.js";

export interface OllamaConfig {
  baseUrl: string;
  chatModel: string;
  embedModel: string;
  embeddingDim: number;
  /** Send `dimensions` so models with a larger native width (e.g. qwen3-embedding) truncate to EMBEDDING_DIM. */
  sendDimensions: boolean;
  /** Prompt plus answer. Ollama silently drops the start of a prompt that doesn't fit, and its default can be too small. */
  contextTokens?: number;
  timeoutMs: number;
}

const embedResponse = z.object({
  model: z.string(),
  embeddings: z.array(z.array(z.number())),
  prompt_eval_count: z.number().optional(),
});

const chatLine = z.object({
  message: z.object({ content: z.string() }).optional(),
  done: z.boolean(),
  done_reason: z.string().optional(),
  prompt_eval_count: z.number().optional(),
  eval_count: z.number().optional(),
  error: z.string().optional(),
});

/** Optional local adapter for Ollama (POST /api/embed, /api/chat with NDJSON streaming). */
export class OllamaProvider implements LlmProvider {
  readonly name = "ollama" as const;
  readonly chatModel: string;
  readonly embedModel: string;
  readonly #cfg: OllamaConfig;

  constructor(cfg: OllamaConfig) {
    this.#cfg = { ...cfg, baseUrl: cfg.baseUrl.replace(/\/+$/, "") };
    this.chatModel = cfg.chatModel;
    this.embedModel = cfg.embedModel;
  }

  async embed(texts: string[], options: { signal?: AbortSignal } = {}): Promise<EmbedResult> {
    if (texts.length === 0) return { embeddings: [], model: this.embedModel, usage: null };
    const res = await postJson(
      "ollama",
      `${this.#cfg.baseUrl}/api/embed`,
      { model: this.embedModel, input: texts, ...(this.#cfg.sendDimensions ? { dimensions: this.#cfg.embeddingDim } : {}) },
      { signal: withTimeout(this.#cfg.timeoutMs, options.signal) },
    );
    const parsed = embedResponse.safeParse(await res.json());
    if (!parsed.success) throw new LlmError("ollama embed response had an unexpected shape", "ollama");
    assertDimensions("ollama", parsed.data.embeddings, this.#cfg.embeddingDim, texts.length);
    return {
      embeddings: parsed.data.embeddings,
      model: parsed.data.model,
      usage: { promptTokens: parsed.data.prompt_eval_count ?? 0, completionTokens: 0 },
    };
  }

  async *streamChat(params: StreamChatParams): AsyncGenerator<ChatChunk> {
    const res = await postJson(
      "ollama",
      `${this.#cfg.baseUrl}/api/chat`,
      {
        model: params.model ?? this.chatModel,
        messages: params.messages,
        stream: true,
        options: {
          ...(this.#cfg.contextTokens ? { num_ctx: this.#cfg.contextTokens } : {}),
          ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
          ...(params.maxTokens !== undefined ? { num_predict: params.maxTokens } : {}),
        },
      },
      { signal: withTimeout(this.#cfg.timeoutMs, params.signal) },
    );
    if (!res.body) throw new LlmError("ollama chat response had no body", "ollama");

    for await (const raw of readLines(res.body)) {
      const line = raw.trim();
      if (!line) continue;
      let json: unknown;
      try {
        json = JSON.parse(line);
      } catch {
        throw new LlmError("ollama stream sent malformed JSON", "ollama");
      }
      const evt = chatLine.safeParse(json);
      if (!evt.success) throw new LlmError("ollama stream event had an unexpected shape", "ollama");
      if (evt.data.error) throw new LlmError(`ollama error: ${evt.data.error}`, "ollama");
      const text = evt.data.message?.content;
      if (text) yield { type: "delta", text };
      if (evt.data.done) {
        yield {
          type: "done",
          finishReason: evt.data.done_reason ?? null,
          usage: { promptTokens: evt.data.prompt_eval_count ?? 0, completionTokens: evt.data.eval_count ?? 0 },
        };
        return;
      }
    }
    throw new LlmError("ollama stream ended without a done event", "ollama");
  }
}
