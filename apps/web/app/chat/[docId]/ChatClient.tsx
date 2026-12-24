"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, streamChat, type ChatSource, type DocumentItem } from "@/lib/api";

interface Turn {
  question: string;
  answer: string;
  sources: ChatSource[];
  citations: number[];
  refused: boolean;
  done: boolean;
  error: string | null;
}

/** Renders [n] markers as superscript links to the matching source. */
function AnswerText({ text, turnIndex }: { text: string; turnIndex: number }) {
  const parts = text.split(/(\[\d{1,2}\])/g);
  return (
    <p className="whitespace-pre-wrap leading-relaxed">
      {parts.map((part, i) => {
        const m = /^\[(\d{1,2})\]$/.exec(part);
        if (!m) return <span key={i}>{part}</span>;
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
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    api<DocumentItem>(`/v1/documents/${docId}`).then(setDoc, (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        window.location.href = `/login?returnTo=/chat/${docId}`;
        return;
      }
      setLoadError(err instanceof ApiError && err.status === 404 ? "Document not found." : (err as Error).message);
    });
    return () => abortRef.current?.abort();
  }, [docId]);

  const update = (i: number, patch: Partial<Turn> | ((t: Turn) => Partial<Turn>)) =>
    setTurns((prev) => prev.map((t, j) => (j === i ? { ...t, ...(typeof patch === "function" ? patch(t) : patch) } : t)));

  async function onAsk(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || asking) return;
    const index = turns.length;
    setTurns((prev) => [...prev, { question: q, answer: "", sources: [], citations: [], refused: false, done: false, error: null }]);
    setQuestion("");
    setAsking(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      for await (const evt of streamChat(docId, q, controller.signal)) {
        if (evt.event === "sources") update(index, { sources: evt.data.sources });
        else if (evt.event === "delta") update(index, (t) => ({ answer: t.answer + evt.data.text }));
        else if (evt.event === "done") update(index, { citations: evt.data.citations, refused: evt.data.refused, done: true });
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

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <Link href="/documents" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Documents
        </Link>
        <h1 className="text-2xl font-semibold">{doc.title}</h1>
      </div>

      {doc.status !== "ready" ? (
        <p className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-600">
          This document is {doc.status === "failed" ? "not available" : "still being processed"}. Try again shortly.
        </p>
      ) : (
        <>
          <div className="space-y-8">
            {turns.map((t, i) => (
              <article key={i} className="space-y-3">
                <p className="font-medium">{t.question}</p>
                {t.answer ? (
                  <AnswerText text={t.answer} turnIndex={i} />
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
                            [{n}]{s.pageNumber ? ` Page ${s.pageNumber}` : ""}
                          </span>{" "}
                          {s.content.length > 280 ? `${s.content.slice(0, 280)}…` : s.content}
                        </li>
                      );
                    })}
                  </ol>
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
}
