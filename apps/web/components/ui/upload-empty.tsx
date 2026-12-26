"use client";

/* Adapted from "Upload Dropzone Empty State" by arihantcodes:
   https://21st.dev/@arihantcodes_1f7b8c4d/components/upload-empty
   The original filled its progress bars on a timer. Here the page passes in the real uploads. */

import { useRef, useState } from "react";
import { motion, useReducedMotion, type Transition, type Variants } from "motion/react";
import { Button } from "@/components/ui/button";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";

const SPRING: Transition = { type: "spring", stiffness: 260, damping: 20 };

export interface Upload {
  id: number;
  name: string;
  size: number;
  /** 0 to 1. */
  progress: number;
  error?: string;
}

interface UploadEmptyProps {
  panelTitle: string;
  meta: string;
  title: string;
  description: string;
  accept: string;
  limits: string;
  uploads: Upload[];
  onFiles: (files: File[]) => void;
  onClearFailed: () => void;
  /** Shorter, for when there is other content below. */
  compact?: boolean;
}

export function UploadEmpty({
  panelTitle,
  meta,
  title,
  description,
  accept,
  limits,
  uploads,
  onFiles,
  onClearFailed,
  compact = false,
}: UploadEmptyProps) {
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // dragenter and dragleave also fire for every child the pointer crosses, so count them.
  const depth = useRef(0);
  const reduced = useReducedMotion();

  const stack: Variants = { hidden: {}, shown: { transition: { staggerChildren: reduced ? 0 : 0.055 } } };
  const item: Variants = reduced
    ? { hidden: { opacity: 0 }, shown: { opacity: 1, transition: { duration: 0.15 } } }
    : { hidden: { opacity: 0, y: 8 }, shown: { opacity: 1, y: 0, transition: SPRING } };

  function onDragEnter(e: React.DragEvent) {
    e.preventDefault();
    depth.current += 1;
    setOver(true);
  }

  function onDragLeave() {
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setOver(false);
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    depth.current = 0;
    setOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) onFiles(files);
  }

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <header className="border-b border-border px-4 py-3">
        <p className="text-sm font-semibold">{panelTitle}</p>
        <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">{meta}</p>
      </header>
      <div className="p-3 sm:p-4">
        <div
          onDragEnter={onDragEnter}
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          className={cn(
            "rounded-lg border border-dashed px-5 transition-colors duration-200 sm:px-8",
            over ? "border-zinc-500 bg-muted" : "border-zinc-300",
            compact ? "py-7" : "py-14",
          )}
        >
          <motion.div variants={stack} initial="hidden" animate="shown" className="flex flex-col items-center text-center">
            <motion.div variants={item} className={cn("relative grid place-items-center", compact ? "mb-3" : "mb-5")}>
              {!compact && <Beam reduced={Boolean(reduced)} />}
              <div
                className={cn(
                  "relative grid place-items-center border border-border bg-card shadow-md",
                  compact ? "size-10 rounded-lg [&_svg]:size-4.5" : "size-14 rounded-xl [&_svg]:size-6",
                )}
              >
                <UploadIcon />
              </div>
            </motion.div>

            <motion.h2 variants={item} className="text-base font-semibold text-balance">
              {over ? "Drop to upload" : title}
            </motion.h2>
            {!compact && (
              <motion.p variants={item} className="mt-2 max-w-[46ch] text-sm text-pretty text-muted-foreground">
                {description}
              </motion.p>
            )}

            {uploads.length > 0 && (
              <ul className="mt-5 flex w-full max-w-md flex-col gap-1.5">
                {uploads.map((u) => (
                  <UploadRow key={u.id} upload={u} />
                ))}
              </ul>
            )}

            <motion.div variants={item} className={cn("flex flex-wrap justify-center gap-2", compact ? "mt-4" : "mt-6")}>
              <Button type="button" size="lg" className="px-3.5" onClick={() => inputRef.current?.click()}>
                <UploadIcon />
                Choose files
              </Button>
              {uploads.some((u) => u.error) && (
                <Button type="button" size="lg" variant="ghost" onClick={onClearFailed}>
                  Clear failed
                </Button>
              )}
            </motion.div>
            <motion.p variants={item} className={cn("text-xs text-muted-foreground", compact ? "mt-3" : "mt-5")}>
              {limits}
            </motion.p>
          </motion.div>

          <input
            ref={inputRef}
            type="file"
            multiple
            accept={accept}
            aria-label="Files to upload"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = ""; // so choosing the same file again still counts as a change
              if (files.length) onFiles(files);
            }}
          />
        </div>
      </div>
    </section>
  );
}

function UploadRow({ upload }: { upload: Upload }) {
  const percent = Math.round(upload.progress * 100);
  return (
    <li className="rounded-lg border border-border bg-card px-3 py-2 text-left">
      <div className="flex items-baseline justify-between gap-3">
        <span className="truncate text-sm font-medium">{upload.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatSize(upload.size)}</span>
      </div>
      {upload.error ? (
        <p role="alert" className="mt-0.5 text-xs text-red-700">
          {upload.error}
        </p>
      ) : (
        <div
          role="progressbar"
          aria-label={`Uploading ${upload.name}`}
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full origin-left bg-primary transition-transform duration-200 motion-reduce:transition-none"
            style={{ transform: `scaleX(${upload.progress})` }}
          />
        </div>
      )}
    </li>
  );
}

/** Light rising behind the icon. Plays once. */
function Beam({ reduced }: { reduced: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
      <motion.span
        initial={reduced ? { opacity: 0 } : { opacity: 0, scaleY: 0.3 }}
        animate={{ opacity: 1, scaleY: 1 }}
        transition={reduced ? { duration: 0.2 } : { type: "spring", stiffness: 300, damping: 30 }}
        style={{ originY: 1 }}
        className="absolute h-39 w-14.5 rounded-full bg-linear-to-t from-black/5 to-transparent to-78% blur-[6px]"
      />
      {!reduced &&
        [0, 1, 2].map((i) => (
          <motion.span
            key={i}
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: [0, 1, 0], y: -34 - i * 8 }}
            transition={{ duration: 1.2, delay: 0.1 + i * 0.16, ease: [0.23, 1, 0.32, 1] }}
            style={{ left: `calc(50% + ${(i - 1) * 18}px)` }}
            className="absolute size-[3px] rounded-full bg-black/10"
          />
        ))}
    </div>
  );
}

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        transform="translate(2, 2)"
        d="M0,11.287 C0,8.876 1.878,6.896 4.231,6.785 L4.44,6.78 L9.23,6.78 L9.23,12.885 C9.23,13.322 9.57,13.668 10,13.668 C10.385,13.668 10.711,13.378 10.763,12.992 L10.77,12.885 L10.77,6.78 L15.55,6.78 C17.93,6.78 19.885,8.691 19.995,11.094 L20,11.308 L20,16.263 C20,18.684 18.122,20.664 15.769,20.775 L15.56,20.78 L4.45,20.78 C2.06,20.78 0.114,18.86 0.005,16.465 L0,16.253 Z M6.55,4.24 C6.268,3.967 6.243,3.538 6.466,3.236 L6.54,3.15 L9.45,0.23 C9.6,0.08 9.79,0 10,0 C10.16,0 10.32,0.051 10.449,0.148 L10.54,0.23 L13.45,3.15 C13.6,3.3 13.68,3.5 13.68,3.69 C13.68,3.89 13.6,4.09 13.45,4.24 C13.177,4.513 12.748,4.538 12.446,4.314 L12.36,4.24 L10.77,2.64 L10.77,6.78 L9.23,6.78 L9.23,2.64 L7.64,4.24 C7.34,4.54 6.85,4.54 6.55,4.24 Z"
      />
    </svg>
  );
}
