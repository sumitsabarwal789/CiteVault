export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface StreamChatParams {
  messages: ChatMessage[];
  /** Overrides the adapter's configured chat model. */
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /** Abort to stop generation (e.g. client disconnected). */
  signal?: AbortSignal;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
}

/** One streamed event: text deltas, then a final `done` with usage if the provider reports it. */
export type ChatChunk =
  | { type: "delta"; text: string }
  | { type: "done"; usage: TokenUsage | null; finishReason: string | null };

export interface EmbedResult {
  /** One vector per input text, in input order. */
  embeddings: number[][];
  model: string;
  usage: TokenUsage | null;
}

export interface LlmProvider {
  readonly name: "cloud" | "ollama";
  readonly chatModel: string;
  readonly embedModel: string;
  embed(texts: string[], options?: { signal?: AbortSignal }): Promise<EmbedResult>;
  streamChat(params: StreamChatParams): AsyncIterable<ChatChunk>;
}
