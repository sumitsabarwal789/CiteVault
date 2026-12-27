"use client";

import { AlertDialog } from "radix-ui";
import { useState } from "react";
import { Creature } from "@/components/Creature";
import { Button } from "@/components/ui/button";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  /** Shown on the button while onConfirm runs. */
  busyLabel: string;
  /** Closes the card when it finishes. If it throws, the message is shown and the card stays open. */
  onConfirm: () => Promise<void>;
  /** Focused when the card closes. */
  returnFocus: React.RefObject<HTMLElement | null>;
}

/** A warning card to agree to before something happens. */
export function ConfirmDialog({ open, onOpenChange, title, children, confirmLabel, busyLabel, onConfirm, returnFocus }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function change(next: boolean) {
    if (busy) return;
    setError(null);
    onOpenChange(next);
  }

  async function confirm() {
    setError(null);
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <AlertDialog.Root open={open} onOpenChange={change}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/45 duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none" />
        <AlertDialog.Content
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            returnFocus.current?.focus();
          }}
          className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-card p-6 shadow-float outline-none duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none sm:p-7"
        >
          <Creature color="peach" busy={busy} className="left-6" />
          <AlertDialog.Title className="text-xl font-bold tracking-[-0.02em]">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 leading-6 text-pretty text-muted-foreground">{children}</AlertDialog.Description>
          {error && (
            <p role="alert" className="mt-4 rounded-lg bg-tag-red px-3.5 py-2.5 text-sm text-tag-red-ink">
              {error}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2.5">
            <AlertDialog.Cancel asChild>
              <Button variant="outline" size="lg" disabled={busy} className="rounded-full px-5">
                Cancel
              </Button>
            </AlertDialog.Cancel>
            <Button variant="destructive" size="lg" disabled={busy} onClick={() => void confirm()} className="rounded-full px-5">
              {busy ? busyLabel : confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
