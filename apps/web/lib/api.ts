export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/** The largest upload the API accepts. */
export const UPLOAD_MAX_MB = Number(process.env.NEXT_PUBLIC_UPLOAD_MAX_MB ?? 25);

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
  isAdmin: boolean;
}

export interface AdminOverview {
  days: number;
  totals: {
    users: number;
    newUsers: number;
    documents: number;
    newDocuments: number;
    storageBytes: number;
    answers: number;
    failedRequests: number;
    tokens: number;
  };
  daily: { day: string; cloud: number; ollama: number }[];
  models: {
    provider: string;
    model: string | null;
    operation: string;
    requests: number;
    failed: number;
    promptTokens: number;
    completionTokens: number;
    medianLatencyMs: number | null;
  }[];
  users: {
    id: string;
    email: string;
    displayName: string | null;
    signIn: string[];
    createdAt: string;
    lastActiveAt: string | null;
    documents: number;
    storageBytes: number;
    answers: number;
    embeddingTokensToday: number;
    generationTokensToday: number;
  }[];
  problems: { id: string; title: string; email: string; status: DocumentStatus; error: string | null; updatedAt: string }[];
  limits: { embedding: number; generation: number };
  llm: {
    mode: "cloud" | "ollama" | "auto";
    cloud: { model: string; keySet: boolean } | null;
    ollama: { status: "ok" | "missing" | "unreachable"; missing: string[] } | null;
  };
}

/** GET /health. Answers 503 with the same body when a check fails. */
export interface Health {
  status: "ok" | "degraded";
  /** Redis is left out where it isn't used, such as on Vercel. */
  checks: Partial<Record<"postgres" | "redis" | "storage", { status: "ok" | "error"; error?: string }>>;
}

export async function fetchHealth(): Promise<Health> {
  const res = await fetch(`${API_URL}/health`);
  if (!res.ok && res.status !== 503) throw await toApiError(res);
  return (await res.json()) as Health;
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

async function toApiError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as { message?: string } | null;
  return new ApiError(res.status, body?.message ?? `Request failed (${res.status})`);
}

/** Fetch against the API with the session cookie. Throws ApiError on non-2xx. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { ...init, credentials: "include" });
  if (!res.ok) throw await toApiError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Uploads one file. Uses XMLHttpRequest because fetch can't report upload progress. */
export function uploadDocument(file: File, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/v1/documents`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      toApiError(new Response(xhr.responseText, { status: xhr.status || 500 })).then(reject, reject);
    };
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

/** The original upload, for the PDF viewer. */
export async function fetchDocumentFile(docId: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(`${API_URL}/v1/documents/${docId}/file`, { credentials: "include", signal });
  if (!res.ok) throw await toApiError(res);
  return res.arrayBuffer();
}

export function loginUrl(provider: string, returnTo: string): string {
  return `${API_URL}/auth/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`;
}

export type ChatEvent =
  | { event: "sources"; data: { sources: ChatSource[] } }
  | { event: "delta"; data: { text: string } }
  /** `model` is only sent to the admin. */
  | { event: "done"; data: { citations: number[]; refused: boolean; model: string | null } }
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
  if (!res.ok || !res.body) throw await toApiError(res);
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
