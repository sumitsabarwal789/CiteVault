"use client";

import { useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { api, type DocumentItem } from "@/lib/api";

/** The Delete button on a document, and the warning it opens. */
export function DeleteDocument({ doc, onDeleted }: { doc: DocumentItem; onDeleted: () => Promise<void> }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  async function onDelete() {
    await api(`/v1/documents/${doc.id}`, { method: "DELETE" });
    await onDeleted();
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Delete ${doc.title}`}
        className="rounded-full px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive pointer-coarse:min-h-11"
      >
        Delete
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete this document?"
        confirmLabel="Delete"
        busyLabel="Deleting…"
        onConfirm={onDelete}
        returnFocus={button}
      >
        <strong className="line-clamp-2 font-semibold break-words text-foreground">{doc.title}</strong>
        The file will be deleted and you won&apos;t be able to ask about it. This can&apos;t be undone.
      </ConfirmDialog>
    </>
  );
}
