import type { ExtractedPage } from "./extract.js";

export interface TextChunk {
  chunkIndex: number;
  content: string;
  pageNumber: number | null;
  /** Rough estimate (chars / 4); used for budgeting, not billing. */
  tokenCount: number;
}

export interface ChunkOptions {
  maxChars: number;
  overlapChars: number;
}

/** Collapses runs of spaces/tabs and blank lines while keeping paragraph breaks. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\t\f\v\u00a0]+/g, " ")
    .replace(/[ ]{2,}/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Splits text that is longer than maxChars at sentence, then word, then hard boundaries. */
function splitLong(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const sentences = text.match(/[^.!?\n]+(?:[.!?]+|\n|$)\s*/g) ?? [text];
  const out: string[] = [];
  let current = "";
  for (const s of sentences) {
    if (s.length > maxChars) {
      if (current) out.push(current.trim());
      current = "";
      for (const piece of splitByWords(s, maxChars)) out.push(piece);
      continue;
    }
    if (current.length + s.length > maxChars) {
      out.push(current.trim());
      current = "";
    }
    current += s;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

function splitByWords(text: string, maxChars: number): string[] {
  const out: string[] = [];
  let current = "";
  for (const word of text.split(/\s+/)) {
    if (!word) continue;
    if (word.length > maxChars) {
      if (current) out.push(current);
      current = "";
      for (let i = 0; i < word.length; i += maxChars) out.push(word.slice(i, i + maxChars));
      continue;
    }
    if (current.length + word.length + 1 > maxChars) {
      out.push(current);
      current = "";
    }
    current = current ? `${current} ${word}` : word;
  }
  if (current) out.push(current);
  return out;
}

/** The last ~overlapChars of a chunk, starting at a word boundary. */
function tail(text: string, overlapChars: number): string {
  if (overlapChars <= 0 || text.length <= overlapChars) return overlapChars > 0 ? text : "";
  const slice = text.slice(text.length - overlapChars);
  const space = slice.indexOf(" ");
  return space >= 0 ? slice.slice(space + 1) : slice;
}

/**
 * Packs paragraphs into chunks of at most maxChars, with overlapChars of the
 * previous chunk repeated at the start of the next. Chunks never span pages,
 * so each one cites exactly one page.
 */
export function chunkPages(pages: readonly ExtractedPage[], opts: ChunkOptions): TextChunk[] {
  const chunks: TextChunk[] = [];
  const bodyMax = Math.max(1, opts.maxChars - opts.overlapChars);

  for (const page of pages) {
    const text = normalizeText(page.text);
    if (!text) continue;
    const paragraphs = text.split(/\n\n/).flatMap((p) => splitLong(p.trim(), bodyMax)).filter(Boolean);

    let current = "";
    let prevTail = "";
    const flush = () => {
      if (!current) return;
      const content = prevTail ? `${prevTail} ${current}` : current;
      chunks.push({
        chunkIndex: chunks.length,
        content,
        pageNumber: page.pageNumber,
        tokenCount: Math.ceil(content.length / 4),
      });
      prevTail = tail(current, opts.overlapChars);
      current = "";
    };

    for (const para of paragraphs) {
      if (current && current.length + para.length + 2 > bodyMax) flush();
      current = current ? `${current}\n\n${para}` : para;
    }
    flush();
  }
  return chunks;
}
