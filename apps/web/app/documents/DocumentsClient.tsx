"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, type DocumentItem, type DocumentStatus } from "@/lib/api";

const STATUS_LABEL: Record<DocumentStatus, string> = {
  pending: "Queued",
  processing: "Processing",
  ready: "Ready",
  failed: "Failed",
};

const STATUS_CLASS: Record<DocumentStatus, string> = {
  pending: "bg-zinc-100 text-zinc-700",
  processing: "bg-amber-50 text-amber-800",
  ready: "bg-emerald-50 text-emerald-800",
  failed: "bg-red-50 text-red-700",
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function DocumentsClient() {
  const [docs, setDocs] = useState<DocumentItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const { items } = await api<{ items: DocumentItem[] }>("/v1/documents?limit=100");
      setDocs(items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        window.location.href = "/login?returnTo=/documents";
        return;
      }
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Poll while anything is still being processed.
  const busy = docs?.some((d) => d.status === "pending" || d.status === "processing") ?? false;
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, [busy, load]);

  async function onUpload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      await api("/v1/documents", { method: "POST", body: form });
      if (fileRef.current) fileRef.current.value = "";
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function onDelete(doc: DocumentItem) {
    if (!window.confirm(`Delete "${doc.title}"? This can't be undone.`)) return;
    try {
      await api(`/v1/documents/${doc.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={onUpload} className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 p-4">
        <input
          ref={fileRef}
          type="file"
          name="file"
          accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
          required
          className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-zinc-100 file:px-3 file:py-1.5 file:text-sm"
        />
        <button
          type="submit"
          disabled={uploading}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700 disabled:opacity-50"
        >
          {uploading ? "Uploading…" : "Upload"}
        </button>
        <span className="text-xs text-zinc-500">PDF, TXT or Markdown, up to 25 MB.</span>
      </form>

      {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {docs === null ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : docs.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">
          No documents yet. Upload one to start asking questions.
        </div>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-4 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{d.title}</p>
                <p className="text-xs text-zinc-500">
                  {formatSize(d.byteSize)}
                  {d.pageCount ? ` · ${d.pageCount} pages` : ""}
                  {d.status === "failed" && d.error ? ` · ${d.error}` : ""}
                </p>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_CLASS[d.status]}`}>{STATUS_LABEL[d.status]}</span>
              {d.status === "ready" ? (
                <Link href={`/chat/${d.id}`} className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-50">
                  Ask
                </Link>
              ) : (
                <span className="w-[52px]" />
              )}
              <button type="button" onClick={() => void onDelete(d)} className="text-zinc-500 hover:text-red-700">
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
