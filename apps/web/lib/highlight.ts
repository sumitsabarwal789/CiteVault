/** Splits after sentence punctuation or line breaks. */
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim());

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}|\p{N}+/gu) ?? []);

/** The answer sentence that a citation marker at `markerStart` belongs to. */
export function claimBefore(answer: string, markerStart: number): string {
  const before = answer.slice(0, markerStart).replace(/\[\d{1,2}\]/g, "").trimEnd();
  return sentences(before).at(-1)?.trim() ?? "";
}

/**
 * The sentence in a cited passage that shares the most words with the claim,
 * or null when nothing overlaps enough to be worth pointing at.
 */
export function closestSentence(passage: string, claim: string): string | null {
  const wanted = words(claim);
  let best: string | null = null;
  let bestShared = 1; // one word in common is usually a coincidence
  // A single line break in PDF text is usually a wrapped line, not the end of a sentence.
  for (const sentence of sentences(passage.replace(/(?<!\n)\n(?!\n)/g, " "))) {
    const shared = [...words(sentence)].filter((w) => wanted.has(w)).length;
    if (shared > bestShared) {
      best = sentence.trim();
      bestShared = shared;
    }
  }
  return best;
}

/**
 * Indexes of the PDF text runs that a passage covers. Whitespace is ignored on
 * both sides: ingestion collapses it, and the PDF splits lines into runs.
 */
export function matchRuns(runs: readonly string[], passage: string): number[] {
  const needle = passage.replace(/\s+/g, "");
  if (!needle) return [];
  let page = "";
  const starts: number[] = [];
  for (const run of runs) {
    starts.push(page.length);
    page += run.replace(/\s+/g, "");
  }
  const from = page.indexOf(needle);
  if (from < 0) return [];
  const to = from + needle.length;
  return runs.flatMap((_, i) => {
    const start = starts[i] ?? 0;
    const end = starts[i + 1] ?? page.length;
    return end > start && start < to && end > from ? [i] : [];
  });
}
