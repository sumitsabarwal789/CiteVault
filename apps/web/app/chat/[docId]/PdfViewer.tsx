"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchDocumentFile } from "@/lib/api";
import { isLowEnd } from "@/lib/device";
import { closestSentence, matchRuns } from "@/lib/highlight";

export interface CitationTarget {
  /** Changes on every click, so clicking the same citation again scrolls back to it. */
  id: number;
  page: number;
  /** The passage the model was given. */
  passage: string;
  /** The answer sentence that cites it. */
  claim: string;
}

const PASSAGE_CLASS = "bg-yellow-300/30";
const SENTENCE_CLASS = "bg-yellow-400/50";

/** The library needs browser globals, so it can't be imported while rendering on the server. */
async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  return pdfjs;
}

export function PdfViewer({ docId, target, onClose }: { docId: string; target: CitationTarget; onClose: () => void }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [aspect, setAspect] = useState(1.3);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [missedId, setMissedId] = useState<number | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const scrolledId = useRef<number | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    let destroy: (() => Promise<void>) | undefined;
    void (async () => {
      try {
        const [pdfjs, data] = await Promise.all([loadPdfjs(), fetchDocumentFile(docId, abort.signal)]);
        if (abort.signal.aborted) return;
        const task = pdfjs.getDocument({ data });
        destroy = () => task.destroy();
        const loaded = await task.promise;
        const first = (await loaded.getPage(1)).getViewport({ scale: 1 });
        if (abort.signal.aborted) return;
        setAspect(first.height / first.width);
        setPdf(loaded);
      } catch (err) {
        if (!abort.signal.aborted) setError(`Couldn't open the PDF. ${(err as Error).message}`);
      }
    })();
    return () => {
      abort.abort();
      void destroy?.();
    };
  }, [docId]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const observer = new ResizeObserver(() => setWidth(Math.max(0, scroller.clientWidth - 32)));
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  /** Scrolls only the viewer. scrollIntoView would move the whole page too. */
  const scrollTo = useCallback((el: Element, offset: number) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset;
  }, []);

  // Go to the page first. That makes it render, and the highlight then sets the exact position.
  useEffect(() => {
    if (!pdf || width === 0 || scrolledId.current === target.id) return;
    const page = scrollerRef.current?.querySelector(`[data-page="${target.page}"]`);
    if (page) scrollTo(page, 16);
  }, [pdf, width, target, scrollTo]);

  const onHighlight = useCallback(
    (id: number, first: Element | null) => {
      setMissedId(first ? null : id);
      // Pages render again when scrolled back into view; don't pull the reader back then.
      if (!first || scrolledId.current === id) return;
      scrolledId.current = id;
      scrollTo(first, (scrollerRef.current?.clientHeight ?? 0) / 3);
    },
    [scrollTo],
  );

  return (
    <aside
      aria-label="Document viewer"
      className="fixed inset-0 z-30 flex flex-col bg-card lg:sticky lg:inset-auto lg:top-20 lg:z-10 lg:h-[calc(100vh-6rem)] lg:rounded-xl lg:border lg:border-border lg:shadow-soft"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 text-sm">
        <p className="font-medium" aria-live="polite">
          Page {target.page}
          {pdf ? ` of ${pdf.numPages}` : ""}
          {missedId === target.id && <span className="font-normal text-muted-foreground"> · couldn&apos;t locate the exact passage</span>}
        </p>
        <button type="button" onClick={onClose} className="-my-3 -mr-3 px-3 py-3 text-muted-foreground hover:text-foreground">
          Close
        </button>
      </div>
      <div ref={scrollerRef} tabIndex={0} role="region" aria-label="PDF pages" className="min-h-0 flex-1 overflow-y-scroll bg-muted p-4 lg:rounded-b-xl">
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : !pdf || width === 0 ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-4">
            {Array.from({ length: pdf.numPages }, (_, i) => (
              <PdfPage
                key={i}
                pdf={pdf}
                pageNumber={i + 1}
                width={width}
                defaultAspect={aspect}
                target={target.page === i + 1 ? target : null}
                onHighlight={onHighlight}
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

interface PdfPageProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  /** Height over width, used to hold the page's space until it renders. */
  defaultAspect: number;
  target: CitationTarget | null;
  onHighlight: (id: number, first: Element | null) => void;
}

/** Draws one page while it is near the visible area, and frees it when it isn't. */
function PdfPage({ pdf, pageNumber, width, defaultAspect, target, onHighlight }: PdfPageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [aspect, setAspect] = useState(defaultAspect);
  const [text, setText] = useState<{ runs: string[]; elements: HTMLElement[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry?.isIntersecting ?? false), {
      root: host.closest('[role="region"]'),
      rootMargin: isLowEnd() ? "200px 0px" : "600px 0px",
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!near || !host) return;
    let cancelled = false;
    let cancelRender: (() => void) | undefined;
    void (async () => {
      try {
        const [pdfjs, page] = await Promise.all([loadPdfjs(), pdf.getPage(pageNumber)]);
        const content = await page.getTextContent();
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: width / base.width });
        const ratio = Math.min(window.devicePixelRatio || 1, isLowEnd() ? 1.5 : 2);
        setAspect(base.height / base.width);

        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.className = "block h-full w-full";
        const layer = document.createElement("div");
        layer.className = "pdf-text";
        layer.style.setProperty("--total-scale-factor", String(viewport.scale));
        host.replaceChildren(canvas, layer);

        const drawing = page.render({ canvas, viewport, ...(ratio === 1 ? {} : { transform: [ratio, 0, 0, ratio, 0, 0] }) });
        const textLayer = new pdfjs.TextLayer({ textContentSource: content, container: layer, viewport });
        cancelRender = () => {
          drawing.cancel();
          textLayer.cancel();
        };
        await Promise.all([drawing.promise, textLayer.render()]);
        if (!cancelled) setText({ runs: textLayer.textContentItemsStr, elements: textLayer.textDivs });
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      cancelRender?.();
      host.replaceChildren();
      setText(null);
      setFailed(false);
    };
  }, [near, pdf, pageNumber, width]);

  useEffect(() => {
    if (!text || !target) return;
    const passage = matchRuns(text.runs, target.passage);
    const sentence = closestSentence(target.passage, target.claim);
    const focus = sentence && passage.length > 0 ? matchRuns(text.runs, sentence) : [];
    const mark = (indexes: number[], name: string, on: boolean) => indexes.forEach((i) => text.elements[i]?.classList.toggle(name, on));
    mark(passage, PASSAGE_CLASS, true);
    mark(focus, SENTENCE_CLASS, true);
    const first = focus[0] ?? passage[0];
    onHighlight(target.id, first === undefined ? null : (text.elements[first] ?? null));
    return () => {
      mark(passage, PASSAGE_CLASS, false);
      mark(focus, SENTENCE_CLASS, false);
    };
  }, [text, target, onHighlight]);

  return (
    <div data-page={pageNumber} className="light relative bg-white shadow-sm" style={{ height: Math.round(width * aspect) }}>
      <div ref={hostRef} className="absolute inset-0" />
      {failed && <p className="p-4 text-sm text-destructive">Couldn&apos;t draw page {pageNumber}.</p>}
    </div>
  );
}
