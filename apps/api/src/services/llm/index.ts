import type { Env } from "../../config/env.js";
import { CloudProvider } from "./cloud.js";
import { OllamaProvider } from "./ollama.js";
import type { LlmProvider } from "./provider.js";

export type { LlmProvider } from "./provider.js";

/** Builds the adapter selected by LLM_PROVIDER. Throws LlmError if it is misconfigured. */
export function createLlmProvider(env: Env): LlmProvider {
  switch (env.LLM_PROVIDER) {
    case "cloud":
      return new CloudProvider({
        baseUrl: env.CLOUD_LLM_BASE_URL,
        apiKey: env.CLOUD_LLM_API_KEY ?? "",
        chatModel: env.CLOUD_LLM_CHAT_MODEL,
        embedModel: env.CLOUD_LLM_EMBED_MODEL,
        embeddingDim: env.EMBEDDING_DIM,
        sendDimensions: env.CLOUD_LLM_EMBED_SEND_DIMENSIONS,
        timeoutMs: env.LLM_TIMEOUT_MS,
      });
    case "ollama":
      return new OllamaProvider({
        baseUrl: env.OLLAMA_BASE_URL,
        chatModel: env.OLLAMA_CHAT_MODEL,
        embedModel: env.OLLAMA_EMBED_MODEL,
        embeddingDim: env.EMBEDDING_DIM,
        sendDimensions: env.OLLAMA_EMBED_SEND_DIMENSIONS,
        timeoutMs: env.LLM_TIMEOUT_MS,
      });
  }
}

/** Whether the selected provider has what it needs, without making a network call. */
export function llmConfigured(env: Env): boolean {
  return env.LLM_PROVIDER === "ollama" || Boolean(env.CLOUD_LLM_API_KEY);
}

/**
 * Resolves the provider on first use, so boot doesn't depend on LLM credentials
 * outside production. Pass `override` (tests) to bypass env entirely.
 */
export function llmAccessor(env: Env, override?: LlmProvider): { get(): LlmProvider; configured: boolean; name: string } {
  let instance: LlmProvider | undefined = override;
  return {
    get: () => (instance ??= createLlmProvider(env)),
    configured: override ? true : llmConfigured(env),
    name: override?.name ?? env.LLM_PROVIDER,
  };
}

export type LlmAccessor = ReturnType<typeof llmAccessor>;
