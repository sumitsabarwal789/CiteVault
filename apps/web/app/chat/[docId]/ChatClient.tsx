"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, streamChat, type ChatSource, type DocumentItem } from "@/lib/api";
import { claimBefore } from "@/lib/highlight";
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
      className="mx-0.5 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-blue-700 hover:bg-blue-100"
    >
      p. {source.pageNumber}
    </button>
  );
}

/** Renders [n] markers as page pills, or as links to the source list when the file has no pages. */
function AnswerText({ text, turnIndex, sources, onOpen }: { text: string; turnIndex: number; sources: ChatSource[]; onOpen: OpenCitation }) {
  const parts = text.split(/(\[\d{1,2}\])/g);
  return (
    <p className="whitespace-pre-wrap leading-relaxed">
      {parts.map((part, i) => {
        const m = /^\[(\d{1,2})\]$/.exec(part);
        const source = m && sources.find((s) => s.n === Number(m[1]));
        if (!m || !source) return <span key={i}>{part}</span>;
        if (source.pageNumber) {
          return <PagePill key={i} source={source} claim={claimBefore(text, parts.slice(0, i).join("").length)} onOpen={onOpen} />;
        }
        return (
          <a key={i} href={`#t${turnIndex}-s${m[1]}`} className="align-super text-xs font-medium text-blue-700 hover:underline">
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
      <section className="space-y-4">
        <p className="text-sm text-red-700">{loadError}</p>
        <Link href="/documents" className="text-sm text-zinc-600 hover:text-zinc-900">
          Back to documents
        </Link>
      </section>
    );
  }
  if (!doc) return <p className="text-sm text-zinc-500">Loading…</p>;

  const chat = (
    <section className="min-w-0 space-y-6">
      <div className="space-y-1">
        <Link href="/documents" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Documents
        </Link>
        <h1 className="text-2xl font-semibold">{doc.title}</h1>
      </div>

      {doc.status !== "ready" ? (
        <p className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-600">
          {doc.status === "failed"
            ? `This document couldn't be processed. ${doc.error ?? ""}`
            : "This document is still being processed. You can ask questions as soon as it's ready."}
        </p>
      ) : (
        <>
          <div className="space-y-8">
            {turns.map((t, i) => (
              <article key={i} className="space-y-3">
                <p className="font-medium">{t.question}</p>
                {t.answer ? (
                  <AnswerText text={t.answer} turnIndex={i} sources={t.sources} onOpen={openCitation} />
                ) : (
                  !t.error && <p className="text-sm text-zinc-500">Thinking…</p>
                )}
                {t.error && <p className="text-sm text-red-700">{t.error}</p>}
                {t.done && !t.refused && t.citations.length > 0 && (
                  <ol className="space-y-2 border-l-2 border-zinc-200 pl-4">
                    {t.citations.map((n) => {
                      const s = t.sources.find((src) => src.n === n);
                      if (!s) return null;
                      return (
                        <li key={n} id={`t${i}-s${n}`} className="text-xs text-zinc-600">
                          <span className="font-medium text-zinc-900">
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
                  <p className="text-xs text-zinc-500">Answered by CiteVaultAI{t.model && ` (${t.model})`}</p>
                )}
              </article>
            ))}
          </div>

          <form onSubmit={onAsk} className="flex gap-3">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a question about this document"
              maxLength={2000}
              aria-label="Question"
              className="flex-1 rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700 disabled:opacity-50"
            >
              {asking ? "Answering…" : "Ask"}
            </button>
          </form>
        </>
      )}
    </section>
  );

  if (!target) return chat;
  // The page column is too narrow for two panes, so on large screens this breaks out of it.
  return (
    <div className="lg:relative lg:left-1/2 lg:grid lg:w-[min(80rem,calc(100vw-3rem))] lg:-translate-x-1/2 lg:grid-cols-2 lg:gap-6">
      {chat}
      <PdfViewer docId={docId} target={target} onClose={() => setTarget(null)} />
    </div>
  );
}
