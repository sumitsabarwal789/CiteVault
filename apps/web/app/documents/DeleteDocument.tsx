"use client";

import { AlertDialog } from "radix-ui";
import { useState } from "react";
import { Creature } from "@/components/Creature";
import { Button } from "@/components/ui/button";
import { api, type DocumentItem } from "@/lib/api";

/** The Delete button on a document, and the warning it opens. */
export function DeleteDocument({ doc, onDeleted }: { doc: DocumentItem; onDeleted: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function onOpenChange(next: boolean) {
    if (deleting) return;
    setError(null);
    setOpen(next);
  }

  async function onDelete() {
    setError(null);
    setDeleting(true);
    try {
      await api(`/v1/documents/${doc.id}`, { method: "DELETE" });
      await onDeleted();
      setOpen(false);
    } catch (err) {
      setError((err as Error).message);
    }
    setDeleting(false);
  }

  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Trigger
        aria-label={`Delete ${doc.title}`}
        className="rounded-full px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive pointer-coarse:min-h-11"
      >
        Delete
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/45 duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-card p-6 shadow-float outline-none duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none sm:p-7">
          <Creature color="peach" busy={deleting} className="left-6" />
          <AlertDialog.Title className="text-xl font-bold tracking-[-0.02em]">Delete this document?</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 leading-6 text-pretty text-muted-foreground">
            <strong className="line-clamp-2 font-semibold break-words text-foreground">{doc.title}</strong>
            The file will be deleted and you won&apos;t be able to ask about it. This can&apos;t be undone.
          </AlertDialog.Description>
          {error && (
            <p role="alert" className="mt-4 rounded-lg bg-tag-red px-3.5 py-2.5 text-sm text-tag-red-ink">
              {error}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2.5">
            <AlertDialog.Cancel asChild>
              <Button variant="outline" size="lg" disabled={deleting} className="rounded-full px-5">
                Cancel
              </Button>
            </AlertDialog.Cancel>
            <Button variant="destructive" size="lg" disabled={deleting} onClick={() => void onDelete()} className="rounded-full px-5">
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
