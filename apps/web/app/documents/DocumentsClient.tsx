"use client";

import Link from "next/link";
import { FileText } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Creature } from "@/components/Creature";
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

/** Behind the file icons, in turn. The same pastels as the creatures. */
const ICON_FILL = ["#f7b7a3", "#f6dc9a", "#cbbdf5", "#a8e0c0"];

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

  const uploading = uploads.some((u) => !u.error);

  return (
    <div className="space-y-6">
      {docs !== null && (
        <div className="relative">
          <Creature color="peach" busy={uploading} className="left-6 sm:left-12" />
          <Creature color="yellow" busy={uploading} className="right-8 w-14 sm:right-20" />
          <UploadEmpty
            title={docs.length === 0 ? "Nothing uploaded yet" : "Drop files here"}
            description="Drop files here, or choose them from your computer. You can ask questions as soon as a document is ready."
            accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
            limits="PDF, TXT or Markdown, up to 25 MB each"
            uploads={uploads}
            onFiles={onFiles}
            onClearFailed={() => setUploads((prev) => prev.filter((u) => !u.error))}
            compact={docs.length > 0}
          />
        </div>
      )}

      {error && <p className="rounded-lg bg-tag-red px-3.5 py-2.5 text-sm text-tag-red-ink">{error}</p>}

      {docs === null && !error && <p className="text-center text-sm">Loading…</p>}
      {docs !== null && docs.length > 0 && (
        <section className="pt-8">
          <h2 className="flex items-baseline gap-2.5 text-2xl font-bold tracking-[-0.03em]">
            Your documents <span className="text-base font-medium tracking-normal tabular-nums">{docs.length}</span>
          </h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {docs.map((d, i) => (
              <li key={d.id} className="flex flex-col rounded-2xl bg-card p-5 text-sm shadow-soft">
                <div className="flex items-start justify-between gap-3">
                  <span className="grid size-10 place-items-center rounded-full text-[#25272d]" style={{ background: ICON_FILL[i % ICON_FILL.length] }}>
                    <FileText aria-hidden="true" className="size-5" />
                  </span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_CLASS[d.status]}`}>{STATUS_LABEL[d.status]}</span>
                </div>
                <p title={d.title} className="mt-4 line-clamp-2 text-lg leading-snug font-bold tracking-tight break-words">
                  {d.title}
                </p>
                <p className="mt-1 text-xs break-words text-muted-foreground">
                  {formatSize(d.byteSize)}
                  {d.pageCount ? ` · ${d.pageCount} ${d.pageCount === 1 ? "page" : "pages"}` : ""}
                </p>
                {d.status === "failed" && d.error && <p className="mt-2 text-xs break-words text-destructive">{d.error}</p>}
                <div className="mt-auto flex items-center justify-between gap-3 pt-5">
                  {d.status === "ready" ? (
                    <Button asChild className="rounded-full px-5">
                      <Link href={`/chat/${d.id}`} aria-label={`Ask ${d.title}`}>
                        Ask
                      </Link>
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">{d.status === "failed" ? "Not available to ask" : "Ready to ask soon"}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => void onDelete(d)}
                    aria-label={`Delete ${d.title}`}
                    className="rounded-full px-2.5 py-1.5 pointer-coarse:min-h-11 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
