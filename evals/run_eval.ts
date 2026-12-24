/**
 * RAG eval runner.
 *
 *   npm run eval -- --validate-only           # check dataset.json (CI)
 *   EVAL_TOKEN=<jwt> npm run eval             # run against a live API + worker
 *   EVAL_TOKEN=<jwt> npm run eval -- --min-accuracy 0.8
 *
 * For each fixture it uploads the text, waits for ingestion, asks every
 * question through the streaming chat endpoint, then scores:
 *   - answerable:   not refused, all `must_include` strings present, cites the expected passage
 *   - unanswerable: refused
 * plus citation precision/recall (a cited source "covers" a fixture passage if
 * it contains that passage's text). Results are written to evals/results/.
 * Get a token with: npm run token:dev -w @citevault/api
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";

const entrySchema = z
  .object({
    id: z.string().min(1),
    fixture: z.string().min(1),
    type: z.enum(["answerable", "unanswerable"]),
    question: z.string().min(1),
    expected_answer: z.string().min(1).nullable(),
    expected_citations: z.array(z.number().int().nonnegative()),
    must_include: z.array(z.string()),
  })
  .superRefine((e, ctx) => {
    if (e.type === "answerable" && (!e.expected_answer || e.expected_citations.length === 0)) {
      ctx.addIssue({ code: "custom", message: `${e.id}: answerable entries need expected_answer and expected_citations` });
    }
    if (e.type === "unanswerable" && (e.expected_answer !== null || e.expected_citations.length > 0)) {
      ctx.addIssue({ code: "custom", message: `${e.id}: unanswerable entries must have no answer or citations` });
    }
  });

const datasetSchema = z
  .object({
    version: z.literal(1),
    description: z.string(),
    fixtures: z.record(z.string(), z.object({ title: z.string(), chunks: z.array(z.string().min(1)).min(1) })),
    entries: z.array(entrySchema).min(1),
  })
  .superRefine((d, ctx) => {
    const seen = new Set<string>();
    for (const e of d.entries) {
      if (seen.has(e.id)) ctx.addIssue({ code: "custom", message: `duplicate id ${e.id}` });
      seen.add(e.id);
      const fixture = d.fixtures[e.fixture];
      if (!fixture) {
        ctx.addIssue({ code: "custom", message: `${e.id}: unknown fixture ${e.fixture}` });
        continue;
      }
      for (const c of e.expected_citations) {
        if (c >= fixture.chunks.length) ctx.addIssue({ code: "custom", message: `${e.id}: citation ${c} out of range` });
      }
    }
  });

export type Dataset = z.infer<typeof datasetSchema>;
type Entry = Dataset["entries"][number];

export async function loadDataset(file = fileURLToPath(new URL("./dataset.json", import.meta.url))): Promise<Dataset> {
  const raw: unknown = JSON.parse(await readFile(file, "utf8"));
  const parsed = datasetSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`dataset.json is invalid:\n${parsed.error.issues.map((i) => `  - ${i.message}`).join("\n")}`);
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// API client
// ---------------------------------------------------------------------------

interface Source {
  n: number;
  content: string;
}

interface ChatResult {
  answer: string;
  sources: Source[];
  citations: number[];
  refused: boolean;
  error: string | null;
}

class Client {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  private headers(extra: Record<string, string> = {}) {
    return { authorization: `Bearer ${this.token}`, ...extra };
  }

  async json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers: { ...this.headers(), ...(init.headers as Record<string, string>) } });
    if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} -> HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  async upload(title: string, text: string): Promise<string> {
    const form = new FormData();
    form.append("title", title);
    form.append("file", new Blob([text], { type: "text/markdown" }), `${title.replace(/[^\w-]+/g, "_")}.md`);
    const doc = await this.json<{ id: string }>("/v1/documents", { method: "POST", body: form });
    return doc.id;
  }

  async waitReady(docId: string, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const doc = await this.json<{ status: string; error: string | null }>(`/v1/documents/${docId}`);
      if (doc.status === "ready") return;
      if (doc.status === "failed") throw new Error(`ingestion failed: ${doc.error ?? "unknown error"}`);
      if (Date.now() > deadline) throw new Error(`ingestion did not finish within ${timeoutMs / 1000}s (is the worker running?)`);
      await new Promise((r) => setTimeout(r, 1_000));
    }
  }

  async chat(docId: string, question: string): Promise<ChatResult> {
    const res = await fetch(`${this.baseUrl}/v1/documents/${docId}/chat`, {
      method: "POST",
      headers: this.headers({ "content-type": "application/json" }),
      body: JSON.stringify({ question }),
    });
    if (!res.ok) throw new Error(`chat -> HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const result: ChatResult = { answer: "", sources: [], citations: [], refused: false, error: null };
    for (const block of (await res.text()).split("\n\n")) {
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (!event || !data) continue;
      const payload = JSON.parse(data);
      if (event === "sources") result.sources = payload.sources;
      else if (event === "delta") result.answer += payload.text;
      else if (event === "done") Object.assign(result, { citations: payload.citations, refused: payload.refused });
      else if (event === "error") result.error = payload.message;
    }
    return result;
  }
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export interface EntryScore {
  id: string;
  type: Entry["type"];
  correct: boolean;
  refused: boolean;
  mustIncludeHit: boolean | null;
  citationPrecision: number | null;
  citationRecall: number | null;
  answer: string;
  error: string | null;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Fixture passage indices covered by the sources the answer cited. */
function coveredPassages(result: ChatResult, passages: string[]): { perCitation: Set<number>[]; covered: Set<number> } {
  const perCitation = result.citations.map((n) => {
    const src = result.sources.find((s) => s.n === n);
    const hits = new Set<number>();
    if (src) passages.forEach((p, i) => norm(src.content).includes(norm(p)) && hits.add(i));
    return hits;
  });
  return { perCitation, covered: new Set(perCitation.flatMap((s) => [...s])) };
}

export function scoreEntry(entry: Entry, passages: string[], result: ChatResult): EntryScore {
  const base = { id: entry.id, type: entry.type, refused: result.refused, answer: result.answer, error: result.error };
  if (entry.type === "unanswerable") {
    return { ...base, correct: result.refused && !result.error, mustIncludeHit: null, citationPrecision: null, citationRecall: null };
  }
  const mustIncludeHit = entry.must_include.every((s) => norm(result.answer).includes(norm(s)));
  const { perCitation, covered } = coveredPassages(result, passages);
  const expected = new Set(entry.expected_citations);
  const relevant = perCitation.filter((hits) => [...hits].some((i) => expected.has(i))).length;
  const citationPrecision = perCitation.length ? relevant / perCitation.length : 0;
  const citationRecall = [...expected].filter((i) => covered.has(i)).length / expected.size;
  return {
    ...base,
    correct: !result.refused && !result.error && mustIncludeHit && citationRecall > 0,
    mustIncludeHit,
    citationPrecision,
    citationRecall,
  };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function summarize(scores: EntryScore[]) {
  const ans = scores.filter((s) => s.type === "answerable");
  const unans = scores.filter((s) => s.type === "unanswerable");
  return {
    total: scores.length,
    accuracy: mean(scores.map((s) => Number(s.correct))) ?? 0,
    answerableAccuracy: mean(ans.map((s) => Number(s.correct))),
    refusalAccuracy: mean(unans.map((s) => Number(s.correct))),
    falseRefusalRate: mean(ans.map((s) => Number(s.refused))),
    citationPrecision: mean(ans.flatMap((s) => (s.citationPrecision == null ? [] : [s.citationPrecision]))),
    citationRecall: mean(ans.flatMap((s) => (s.citationRecall == null ? [] : [s.citationRecall]))),
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const pct = (x: number | null) => (x == null ? "n/a" : `${(x * 100).toFixed(0)}%`);

async function main() {
  const { values } = parseArgs({
    options: {
      "validate-only": { type: "boolean", default: false },
      "api-url": { type: "string", default: process.env.EVAL_API_URL ?? "http://localhost:4000" },
      "min-accuracy": { type: "string", default: "0" },
      "ingest-timeout": { type: "string", default: "120" },
      keep: { type: "boolean", default: false },
    },
  });

  const dataset = await loadDataset();
  const answerable = dataset.entries.filter((e) => e.type === "answerable").length;
  console.log(`dataset.json OK: ${dataset.entries.length} entries (${answerable} answerable, ${dataset.entries.length - answerable} unanswerable)`);
  if (values["validate-only"]) return;

  const token = process.env.EVAL_TOKEN;
  if (!token) {
    console.error("EVAL_TOKEN is not set. Get one with `npm run token:dev -w @citevault/api`, or pass --validate-only.");
    process.exit(2);
  }
  const minAccuracy = Number(values["min-accuracy"]);
  const client = new Client(values["api-url"].replace(/\/+$/, ""), token);

  const docIds: Record<string, string> = {};
  const scores: EntryScore[] = [];
  try {
    for (const [name, fixture] of Object.entries(dataset.fixtures)) {
      process.stdout.write(`ingesting fixture "${name}"... `);
      const docId = await client.upload(fixture.title, fixture.chunks.join("\n\n"));
      docIds[name] = docId;
      await client.waitReady(docId, Number(values["ingest-timeout"]) * 1000);
      console.log("ready");
    }

    for (const entry of dataset.entries) {
      const docId = docIds[entry.fixture];
      const passages = dataset.fixtures[entry.fixture]?.chunks ?? [];
      if (!docId) throw new Error(`fixture ${entry.fixture} was not ingested`);
      const result = await client.chat(docId, entry.question).catch(
        (err: unknown): ChatResult => ({ answer: "", sources: [], citations: [], refused: false, error: (err as Error).message }),
      );
      const score = scoreEntry(entry, passages, result);
      scores.push(score);
      console.log(`  ${score.correct ? "PASS" : "FAIL"} [${entry.type}] ${entry.id}: ${score.error ?? score.answer.slice(0, 100).replace(/\n/g, " ")}`);
    }
  } finally {
    if (!values.keep) {
      for (const id of Object.values(docIds)) await client.json(`/v1/documents/${id}`, { method: "DELETE" }).catch(() => undefined);
    }
  }

  const summary = summarize(scores);
  console.log(
    `\naccuracy ${pct(summary.accuracy)} | answerable ${pct(summary.answerableAccuracy)} | refusals ${pct(summary.refusalAccuracy)}` +
      ` | false refusals ${pct(summary.falseRefusalRate)} | citation P ${pct(summary.citationPrecision)} R ${pct(summary.citationRecall)}`,
  );

  const outDir = fileURLToPath(new URL("./results/", import.meta.url));
  await mkdir(outDir, { recursive: true });
  const outFile = `${outDir}${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  await writeFile(outFile, JSON.stringify({ apiUrl: values["api-url"], summary, scores }, null, 2));
  console.log(`results: ${outFile}`);

  if (summary.accuracy < minAccuracy) {
    console.error(`accuracy ${pct(summary.accuracy)} is below --min-accuracy ${pct(minAccuracy)}`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err: unknown) => {
    console.error((err as Error).message);
    process.exit(1);
  });
}
