"use client";

import Link from "next/link";
import { FileText } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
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
  pending: "bg-accent text-muted-foreground",
  processing: "bg-tag-yellow text-tag-yellow-ink",
  ready: "bg-tag-green text-tag-green-ink",
  failed: "bg-tag-red text-tag-red-ink",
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

      {error && <p className="rounded-lg bg-tag-red px-3.5 py-2.5 text-sm text-tag-red-ink">{error}</p>}

      {docs === null && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {docs !== null && docs.length > 0 && (
        <ul className="divide-y divide-border border-y border-border">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-3.5 text-sm sm:gap-4 sm:px-2">
              <FileText aria-hidden="true" className="size-5 shrink-0 text-primary max-sm:hidden" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-semibold tracking-tight">{d.title}</p>
                <p className="text-xs text-muted-foreground">
                  {formatSize(d.byteSize)}
                  {d.pageCount ? ` · ${d.pageCount} ${d.pageCount === 1 ? "page" : "pages"}` : ""}
                  {d.status === "failed" && d.error ? ` · ${d.error}` : ""}
                </p>
              </div>
              <span className={`rounded-sm px-1.5 py-0.5 text-xs font-medium ${STATUS_CLASS[d.status]}`}>{STATUS_LABEL[d.status]}</span>
              {d.status === "ready" ? (
                <Button asChild variant="secondary">
                  <Link href={`/chat/${d.id}`}>Ask</Link>
                </Button>
              ) : (
                <span className="w-[54px]" />
              )}
              <button type="button" onClick={() => void onDelete(d)} className="rounded-md px-1.5 py-1 text-muted-foreground hover:text-destructive">
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
