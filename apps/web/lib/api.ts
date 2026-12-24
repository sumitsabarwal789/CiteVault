export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export type DocumentStatus = "pending" | "processing" | "ready" | "failed";

export interface DocumentItem {
  id: string;
  title: string;
  mimeType: string;
  byteSize: number;
  status: DocumentStatus;
  error: string | null;
  pageCount: number | null;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface ChatSource {
  n: number;
  chunkId: string;
  pageNumber: number | null;
  content: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Fetch against the API with the session cookie. Throws ApiError on non-2xx. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { ...init, credentials: "include" });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(res.status, body?.message ?? `Request failed (${res.status})`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export function loginUrl(provider: string, returnTo: string): string {
  return `${API_URL}/auth/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`;
}

export type ChatEvent =
  | { event: "sources"; data: { sources: ChatSource[] } }
  | { event: "delta"; data: { text: string } }
  | { event: "done"; data: { citations: number[]; refused: boolean } }
  | { event: "error"; data: { message: string } };

/** POSTs a question and yields server-sent events as they arrive. */
export async function* streamChat(docId: string, question: string, signal?: AbortSignal): AsyncGenerator<ChatEvent> {
  const res = await fetch(`${API_URL}/v1/documents/${docId}/chat`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question }),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(res.status, body?.message ?? `Request failed (${res.status})`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (event && data) yield { event, data: JSON.parse(data) } as ChatEvent;
    }
  }
}
