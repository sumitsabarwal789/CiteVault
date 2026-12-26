import { LlmError } from "../../lib/errors.js";
import type { ChatChunk, EmbedResult, LlmProvider, StreamChatParams } from "./provider.js";

export interface AutoConfig {
  /** Null when no API key is set; Ollama then answers everything. */
  cloud: LlmProvider | null;
  ollama: LlmProvider;
  /** How long the cloud model has to start answering. */
  firstTokenTimeoutMs: number;
  /** After a cloud failure, go straight to Ollama for this long. */
  retryAfterMs: number;
  onFallback?: (err: unknown) => void;
}

/**
 * Cloud model for answers when it is reachable, Ollama when it isn't.
 *
 * Embeddings always come from Ollama. Vectors from different models can't be
 * compared, so switching would break search over documents already indexed.
 */
export class AutoProvider implements LlmProvider {
  readonly name = "auto" as const;
  readonly chatModel: string;
  readonly embedModel: string;
  readonly #cfg: AutoConfig;
  #skipCloudUntil = 0;

  constructor(cfg: AutoConfig) {
    this.#cfg = cfg;
    this.chatModel = (cfg.cloud ?? cfg.ollama).chatModel;
    this.embedModel = cfg.ollama.embedModel;
  }

  async embed(texts: string[], options: { signal?: AbortSignal } = {}): Promise<EmbedResult> {
    return { ...(await this.#cfg.ollama.embed(texts, options)), provider: this.#cfg.ollama.name };
  }

  async *streamChat(params: StreamChatParams): AsyncGenerator<ChatChunk> {
    const { cloud, ollama } = this.#cfg;
    if (cloud && Date.now() >= this.#skipCloudUntil) {
      let started = false;
      try {
        for await (const chunk of this.#cloudChat(cloud, params)) {
          if (!started && chunk.type === "delta") {
            started = true;
            yield { type: "model", provider: cloud.name, model: cloud.chatModel };
          }
          if (started) yield chunk;
        }
        if (started) return;
        throw new LlmError("cloud returned an empty answer", cloud.name);
      } catch (err) {
        // Once text has been shown, a second model can't continue it.
        if (started || params.signal?.aborted) throw err;
        this.#skipCloudUntil = Date.now() + this.#cfg.retryAfterMs;
        this.#cfg.onFallback?.(err);
      }
    }
    yield { type: "model", provider: ollama.name, model: ollama.chatModel };
    yield* ollama.streamChat(params);
  }

  /** The cloud stream, aborted if its first token takes too long. */
  async *#cloudChat(cloud: LlmProvider, params: StreamChatParams): AsyncGenerator<ChatChunk> {
    const slow = new AbortController();
    const timer = setTimeout(() => slow.abort(new Error("cloud took too long to start")), this.#cfg.firstTokenTimeoutMs);
    try {
      const signal = params.signal ? AbortSignal.any([params.signal, slow.signal]) : slow.signal;
      for await (const chunk of cloud.streamChat({ ...params, signal })) {
        clearTimeout(timer);
        yield chunk;
      }
    } finally {
      clearTimeout(timer);
    }
  }
}
