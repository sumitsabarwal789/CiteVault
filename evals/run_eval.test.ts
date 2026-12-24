import { describe, expect, it } from "vitest";
import { loadDataset, scoreEntry, summarize } from "./run_eval.js";

const passages = ["Employees get 20 vacation days.", "Expenses are due in 30 days."];
const entry = {
  id: "a",
  fixture: "f",
  type: "answerable" as const,
  question: "q",
  expected_answer: "20 days",
  expected_citations: [0],
  must_include: ["20"],
};

describe("scoring", () => {
  it("passes a correct, cited answer", () => {
    const s = scoreEntry(entry, passages, {
      answer: "You get 20 days [1].",
      sources: [{ n: 1, content: "Employees get 20 vacation days." }, { n: 2, content: "Expenses are due in 30 days." }],
      citations: [1],
      refused: false,
      error: null,
    });
    expect(s).toMatchObject({ correct: true, citationPrecision: 1, citationRecall: 1 });
  });

  it("fails an answer that cites the wrong passage or misses required text", () => {
    const wrongCite = scoreEntry(entry, passages, {
      answer: "You get 20 days [2].",
      sources: [{ n: 2, content: "Expenses are due in 30 days." }],
      citations: [2],
      refused: false,
      error: null,
    });
    expect(wrongCite).toMatchObject({ correct: false, citationPrecision: 0, citationRecall: 0 });
    const missing = scoreEntry(entry, passages, {
      answer: "Some days [1].",
      sources: [{ n: 1, content: passages[0] ?? "" }],
      citations: [1],
      refused: false,
      error: null,
    });
    expect(missing.correct).toBe(false);
  });

  it("scores unanswerable entries on refusal", () => {
    const u = { ...entry, type: "unanswerable" as const, expected_answer: null, expected_citations: [], must_include: [] };
    expect(scoreEntry(u, passages, { answer: "x", sources: [], citations: [], refused: true, error: null }).correct).toBe(true);
    expect(scoreEntry(u, passages, { answer: "x", sources: [], citations: [], refused: false, error: null }).correct).toBe(false);
  });

  it("summarizes", () => {
    const s = summarize([
      { id: "1", type: "answerable", correct: true, refused: false, mustIncludeHit: true, citationPrecision: 1, citationRecall: 1, answer: "", error: null },
      { id: "2", type: "unanswerable", correct: false, refused: false, mustIncludeHit: null, citationPrecision: null, citationRecall: null, answer: "", error: null },
    ]);
    expect(s).toMatchObject({ total: 2, accuracy: 0.5, answerableAccuracy: 1, refusalAccuracy: 0 });
  });

  it("the seed dataset is valid", async () => {
    const d = await loadDataset();
    expect(d.entries.filter((e) => e.type === "answerable")).toHaveLength(3);
    expect(d.entries.filter((e) => e.type === "unanswerable")).toHaveLength(2);
  });
});
