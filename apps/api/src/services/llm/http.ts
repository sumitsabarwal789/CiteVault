import { LlmError } from "../../lib/errors.js";

/** Merges a caller signal with a timeout so every request is bounded. */
export function withTimeout(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** POSTs JSON; throws LlmError with a truncated body on non-2xx. */
export async function postJson(
  provider: string,
  url: string,
  body: unknown,
  init: { headers?: Record<string, string>; signal: AbortSignal },
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...init.headers },
      body: JSON.stringify(body),
      signal: init.signal,
    });
  } catch (err) {
    const reason = (err as Error).name === "TimeoutError" ? "timed out" : (err as Error).message;
    throw new LlmError(`${provider} request failed: ${reason}`, provider, undefined, { cause: err });
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new LlmError(`${provider} returned HTTP ${res.status}: ${text.slice(0, 500)}`, provider, res.status);
  }
  return res;
}

/** Yields complete lines from a streamed response body. */
export async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      yield buffer.slice(0, nl).replace(/\r$/, "");
      buffer = buffer.slice(nl + 1);
    }
  }
  buffer += decoder.decode();
  if (buffer.length > 0) yield buffer;
}

export function assertDimensions(provider: string, embeddings: number[][], expected: number, count: number): void {
  if (embeddings.length !== count) {
    throw new LlmError(`${provider} returned ${embeddings.length} embeddings for ${count} inputs`, provider);
  }
  const bad = embeddings.find((e) => e.length !== expected);
  if (bad) {
    throw new LlmError(
      `${provider} embedding model returned ${bad.length} dimensions; schema expects ${expected}`,
      provider,
    );
  }
}
