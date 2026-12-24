/**
 * Eval runner (stub). Today it validates dataset.json and prints the plan;
 * once the /chat endpoint exists it will run each question against it and
 * score the answers.
 *
 *   npm run eval            # validate + summarize
 *   npm run eval -- --strict  # also exit 1 because scoring isn't implemented yet
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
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

export async function loadDataset(file = fileURLToPath(new URL("./dataset.json", import.meta.url))): Promise<Dataset> {
  const raw: unknown = JSON.parse(await readFile(file, "utf8"));
  const parsed = datasetSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`dataset.json is invalid:\n${parsed.error.issues.map((i) => `  - ${i.message}`).join("\n")}`);
  }
  return parsed.data;
}

async function main() {
  const strict = process.argv.includes("--strict");
  const dataset = await loadDataset();
  const answerable = dataset.entries.filter((e) => e.type === "answerable").length;
  const unanswerable = dataset.entries.length - answerable;

  console.log(`dataset.json OK: ${dataset.entries.length} entries (${answerable} answerable, ${unanswerable} unanswerable)`);
  for (const e of dataset.entries) console.log(`  [${e.type}] ${e.id}: ${e.question}`);
  console.log("\nScoring is not implemented yet: it needs the ingestion pipeline and /chat endpoint.");
  console.log("Planned metrics: citation precision/recall, must_include hit rate, refusal accuracy on unanswerable.");

  if (strict) process.exit(1);
}

main().catch((err: unknown) => {
  console.error((err as Error).message);
  process.exit(1);
});
