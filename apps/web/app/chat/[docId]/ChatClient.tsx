"use client";

import Link from "next/link";
import { ArrowUp, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Page } from "@/components/Page";
import { Button } from "@/components/ui/button";
import { api, ApiError, streamChat, type ChatSource, type DocumentItem } from "@/lib/api";
import { claimBefore } from "@/lib/highlight";
import { cn } from "@/lib/utils";
import { PdfViewer, type CitationTarget } from "./PdfViewer";

interface Turn {
  question: string;
  answer: string;
  sources: ChatSource[];
  citations: number[];
  refused: boolean;
  model: string | null;
  done: boolean;
  error: string | null;
}

type OpenCitation = (source: ChatSource, claim: string) => void;

function PagePill({ source, claim, onOpen }: { source: ChatSource; claim: string; onOpen: OpenCitation }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(source, claim)}
      aria-label={`Source ${source.n}: show page ${source.pageNumber} in the document`}
      className="mx-0.5 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium whitespace-nowrap text-secondary-foreground hover:bg-secondary-hover"
    >
      p. {source.pageNumber}
    </button>
  );
}

/**
 * Renders [n] markers as page pills, or as links to the source list when the file has no pages.
 * Models also write Markdown bold and bullets, so those are shown properly too.
 */
function AnswerText({ text, turnIndex, sources, onOpen }: { text: string; turnIndex: number; sources: ChatSource[]; onOpen: OpenCitation }) {
  const parts = text.split(/(\[\d{1,2}\]|\*\*[^*\n[]+\*\*)/g);
  return (
    <p className="whitespace-pre-wrap leading-relaxed">
      {parts.map((part, i) => {
        const m = /^\[(\d{1,2})\]$/.exec(part);
        const source = m && sources.find((s) => s.n === Number(m[1]));
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
        // A bullet has to start a line. A part that follows a citation or bold text doesn't.
        if (!m || !source) return <span key={i}>{part.replace(i === 0 ? /(^|\n)[ \t]*[*-] +/g : /(\n)[ \t]*[*-] +/g, "$1• ")}</span>;
        if (source.pageNumber) {
          return <PagePill key={i} source={source} claim={claimBefore(text, parts.slice(0, i).join("").length)} onOpen={onOpen} />;
        }
        return (
          <a key={i} href={`#t${turnIndex}-s${m[1]}`} className="align-super text-xs font-medium text-secondary-foreground hover:underline">
            [{m[1]}]
          </a>
        );
      })}
    </p>
  );
}

export function ChatClient({ docId }: { docId: string }) {
  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [target, setTarget] = useState<CitationTarget | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const openCitation: OpenCitation = (source, claim) => {
    const page = source.pageNumber;
    if (page) setTarget((prev) => ({ id: (prev?.id ?? 0) + 1, page, passage: source.content, claim }));
  };

  const load = useCallback(() => {
    api<DocumentItem>(`/v1/documents/${docId}`).then(setDoc, (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        window.location.href = `/login?returnTo=/chat/${docId}`;
        return;
      }
      setLoadError(err instanceof ApiError && err.status === 404 ? "Document not found." : (err as Error).message);
    });
  }, [docId]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  // Poll until the document is ready, as the Documents page does.
  const busy = doc?.status === "pending" || doc?.status === "processing";
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [busy, load]);

  const update = (i: number, patch: Partial<Turn> | ((t: Turn) => Partial<Turn>)) =>
    setTurns((prev) => prev.map((t, j) => (j === i ? { ...t, ...(typeof patch === "function" ? patch(t) : patch) } : t)));

  async function onAsk(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || asking) return;
    const index = turns.length;
    setTurns((prev) => [...prev, { question: q, answer: "", sources: [], citations: [], refused: false, model: null, done: false, error: null }]);
    setQuestion("");
    setAsking(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      for await (const evt of streamChat(docId, q, controller.signal)) {
        if (evt.event === "sources") update(index, { sources: evt.data.sources });
        else if (evt.event === "delta") update(index, (t) => ({ answer: t.answer + evt.data.text }));
        else if (evt.event === "done") update(index, { citations: evt.data.citations, refused: evt.data.refused, model: evt.data.model, done: true });
        else if (evt.event === "error") update(index, { error: evt.data.message, done: true });
      }
    } catch (err) {
      if (!controller.signal.aborted) update(index, { error: (err as Error).message, done: true });
    } finally {
      setAsking(false);
    }
  }

  if (loadError) {
    return (
      <Page>
        <p className="mb-4 rounded-lg bg-tag-red px-3.5 py-2.5 text-sm text-tag-red-ink">{loadError}</p>
        <Link href="/documents" className="text-sm text-muted-foreground hover:text-foreground">
          Back to documents
        </Link>
      </Page>
    );
  }
  if (!doc) {
    return (
      <Page>
        <p className="text-sm text-muted-foreground">Loading…</p>
      </Page>
    );
  }

  const chat = (
    <section className={cn("flex min-w-0 flex-col gap-8", !target && "mx-auto max-w-3xl")}>
      <div className="space-y-3">
        <Link href="/documents" className="block w-fit text-sm text-muted-foreground hover:text-foreground">
          ← Documents
        </Link>
        <h1 className="text-3xl font-bold tracking-[-0.03em] text-balance break-words sm:text-4xl">{doc.title}</h1>
      </div>

      {doc.status !== "ready" ? (
        <p className="rounded-xl bg-muted px-5 py-4 text-sm text-muted-foreground">
          {doc.status === "failed"
            ? `This document couldn't be processed. ${doc.error ?? ""}`
            : "This document is still being processed. You can ask questions as soon as it's ready."}
        </p>
      ) : (
        <>
          {turns.length === 0 && (
            <p className="rounded-xl bg-muted px-5 py-4 text-sm text-muted-foreground">
              Answers come only from this document. Each one shows the passages it used, so you can check it.
            </p>
          )}
          <div className="space-y-10 empty:hidden">
            {turns.map((t, i) => (
              <article key={i} className="space-y-4">
                <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-accent px-4 py-2.5 break-words">{t.question}</p>
                {t.answer ? (
                  <AnswerText text={t.answer} turnIndex={i} sources={t.sources} onOpen={openCitation} />
                ) : (
                  !t.error && <p className="text-sm text-muted-foreground">Thinking…</p>
                )}
                {t.error && <p className="text-sm text-destructive">{t.error}</p>}
                {t.done && !t.refused && t.citations.length > 0 && (
                  <ol className="space-y-3 rounded-xl bg-muted p-4">
                    {t.citations.map((n) => {
                      const s = t.sources.find((src) => src.n === n);
                      if (!s) return null;
                      return (
                        <li key={n} id={`t${i}-s${n}`} className="text-xs leading-relaxed text-muted-foreground">
                          <span className="font-medium text-foreground">
                            [{n}]
                          </span>{" "}
                          {s.pageNumber && (
                            <PagePill source={s} claim={claimBefore(t.answer, t.answer.indexOf(`[${n}]`))} onOpen={openCitation} />
                          )}{" "}
                          {s.content.length > 280 ? `${s.content.slice(0, 280)}…` : s.content}
                        </li>
                      );
                    })}
                  </ol>
                )}
                {t.done && !t.error && (
                  <p className="text-xs text-muted-foreground">Answered by CiteVaultAI{t.model && ` (${t.model})`}</p>
                )}
              </article>
            ))}
          </div>

          <form
            onSubmit={onAsk}
            className="sticky bottom-4 flex items-center gap-2 rounded-2xl border border-border bg-card p-2 pl-4 shadow-float focus-within:border-primary focus-within:ring-3 focus-within:ring-ring/25"
          >
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a question about this document"
              maxLength={2000}
              aria-label="Question"
              className="min-w-0 flex-1 bg-transparent py-1.5 outline-none placeholder:text-muted-foreground"
            />
            <Button type="submit" size="icon-lg" disabled={asking || !question.trim()} aria-label={asking ? "Answering" : "Ask"} className="rounded-full">
              {asking ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : <ArrowUp />}
            </Button>
          </form>
        </>
      )}
    </section>
  );

  if (!target) return <Page>{chat}</Page>;
  // The page column is too narrow for two panes, so on large screens this breaks out of it.
  return (
    <Page>
      <div className="lg:relative lg:left-1/2 lg:grid lg:w-[min(80rem,calc(100vw-3rem))] lg:-translate-x-1/2 lg:grid-cols-2 lg:gap-8">
        {chat}
        <PdfViewer docId={docId} target={target} onClose={() => setTarget(null)} />
      </div>
    </Page>
  );
}
