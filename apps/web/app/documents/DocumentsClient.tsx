"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { UploadEmpty, type Upload } from "@/components/ui/upload-empty";
import { api, ApiError, uploadDocument, type DocumentItem, type DocumentStatus } from "@/lib/api";
import { formatSize } from "@/lib/format";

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

// The API's default UPLOAD_MAX_BYTES. Checked here too, so a large file is refused before it's sent.
const MAX_BYTES = 25 * 1024 * 1024;

/** Dropped files skip the file picker's type filter, so check them before uploading. */
function fileProblem(file: File): string | undefined {
  if (!/\.(pdf|txt|md|markdown)$/i.test(file.name)) return "Only PDF, TXT and Markdown files work.";
  if (file.size > MAX_BYTES) return "This file is over 25 MB.";
  return undefined;
}

export function DocumentsClient() {
  const [docs, setDocs] = useState<DocumentItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const nextId = useRef(0);
  const queue = useRef(Promise.resolve());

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

  const patchUpload = (id: number, patch: Partial<Upload>) =>
    setUploads((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)));

  /** Adds files to the queue. They upload one at a time; failures stay listed with the reason. */
  function onFiles(files: File[]) {
    const added = files.map((file) => ({ file, id: (nextId.current += 1), error: fileProblem(file) }));
    setUploads((prev) => [...prev, ...added.map(({ file, id, error }) => ({ id, name: file.name, size: file.size, progress: 0, error }))]);
    for (const { file, id, error } of added) {
      if (error) continue;
      queue.current = queue.current.then(async () => {
        try {
          await uploadDocument(file, (progress) => patchUpload(id, { progress }));
          await load();
          setUploads((prev) => prev.filter((u) => u.id !== id));
        } catch (err) {
          patchUpload(id, { error: (err as Error).message });
        }
      });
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
      {docs !== null && (
        <UploadEmpty
          panelTitle="Upload"
          meta={docs.length === 0 ? "No documents yet" : `${docs.length} document${docs.length === 1 ? "" : "s"}`}
          title={docs.length === 0 ? "Nothing uploaded yet" : "Drop files here"}
          description="Drop files here, or choose them from your computer. You can ask questions as soon as a document is ready."
          accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
          limits="PDF, TXT or Markdown, up to 25 MB each"
          uploads={uploads}
          onFiles={onFiles}
          onClearFailed={() => setUploads((prev) => prev.filter((u) => !u.error))}
          compact={docs.length > 0}
        />
      )}

      {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {docs === null && !error && <p className="text-sm text-zinc-500">Loading…</p>}
      {docs !== null && docs.length > 0 && (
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
