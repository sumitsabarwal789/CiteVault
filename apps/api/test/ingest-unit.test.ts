import { describe, expect, it } from "vitest";
import { chunkPages, normalizeText } from "../src/services/ingest/chunk.js";
import { IngestPermanentError } from "../src/services/ingest/errors.js";
import { detectMime, extractPages } from "../src/services/ingest/extract.js";
import { extractCitations, isRefusal, REFUSAL_TEXT } from "../src/services/chat/answer.js";
import { assertSafeKey } from "../src/services/storage/types.js";
import { tempStorage } from "./helpers.js";
import { makePdf } from "./pdf.js";

describe("chunkPages", () => {
  it("packs paragraphs and never exceeds maxChars", () => {
    const para = "word ".repeat(60).trim(); // ~300 chars
    const text = Array.from({ length: 10 }, () => para).join("\n\n");
    const chunks = chunkPages([{ pageNumber: null, text }], { maxChars: 800, overlapChars: 100 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(800);
    expect(chunks.map((c) => c.chunkIndex)).toEqual(chunks.map((_, i) => i));
  });

  it("repeats the tail of the previous chunk as overlap", () => {
    const text = ["alpha ".repeat(50), "bravo ".repeat(50), "charlie ".repeat(50)].join("\n\n");
    const [first, second] = chunkPages([{ pageNumber: 1, text }], { maxChars: 400, overlapChars: 60 });
    expect(second?.content.startsWith("alpha")).toBe(true);
    expect(first?.content).toContain("alpha");
  });

  it("keeps chunks within a page and records the page number", () => {
    const chunks = chunkPages(
      [
        { pageNumber: 1, text: "First page text." },
        { pageNumber: 2, text: "   " },
        { pageNumber: 3, text: "Third page text." },
      ],
      { maxChars: 1000, overlapChars: 0 },
    );
    expect(chunks.map((c) => [c.pageNumber, c.content])).toEqual([
      [1, "First page text."],
      [3, "Third page text."],
    ]);
  });

  it("hard-splits a single enormous word", () => {
    const chunks = chunkPages([{ pageNumber: null, text: "x".repeat(2500) }], { maxChars: 1000, overlapChars: 0 });
    expect(chunks.every((c) => c.content.length <= 1000)).toBe(true);
    expect(chunks.map((c) => c.content).join("")).toBe("x".repeat(2500));
  });

  it("normalizes whitespace but keeps paragraphs", () => {
    expect(normalizeText("a \t b\r\n\r\n\r\n\r\nc  ")).toBe("a b\n\nc");
  });
});

describe("detectMime / extractPages", () => {
  it("detects PDF by magic bytes regardless of filename", () => {
    expect(detectMime("notes.txt", makePdf(["hi"]))).toBe("application/pdf");
  });

  it("distinguishes markdown and plain text by extension", () => {
    expect(detectMime("a.md", Buffer.from("# Title"))).toBe("text/markdown");
    expect(detectMime("a.txt", Buffer.from("hello"))).toBe("text/plain");
  });

  it("rejects binary and invalid UTF-8", () => {
    expect(detectMime("a.txt", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1]))).toBeNull();
    expect(detectMime("a.txt", Buffer.from([0xc3, 0x28]))).toBeNull();
    expect(detectMime("a.txt", Buffer.alloc(0))).toBeNull();
  });

  it("extracts per-page text from a PDF", async () => {
    const pages = await extractPages(makePdf(["Hello page one", "Second page here"]), "application/pdf");
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({ pageNumber: 1 });
    expect(pages[0]?.text).toContain("Hello page one");
    expect(pages[1]?.text).toContain("Second page here");
  });

  it("raises a permanent error for a corrupt PDF", async () => {
    await expect(extractPages(Buffer.from("%PDF-1.4 garbage"), "application/pdf")).rejects.toBeInstanceOf(IngestPermanentError);
  });

  it("strips a UTF-8 BOM from text", async () => {
    const [page] = await extractPages(Buffer.from("\uFEFFhello"), "text/plain");
    expect(page?.text).toBe("hello");
  });
});

describe("citations and refusals", () => {
  it("keeps only markers that point at a source, deduplicated in order", () => {
    expect(extractCitations("A [2]. B [1][2]. C [7]. D [0].", 3)).toEqual([2, 1]);
  });

  it("recognises the refusal text with minor variations", () => {
    expect(isRefusal(REFUSAL_TEXT)).toBe(true);
    expect(isRefusal(`"${REFUSAL_TEXT.toUpperCase()}"`)).toBe(true);
    expect(isRefusal("Employees get 20 days [1].")).toBe(false);
  });
});

describe("storage keys", () => {
  it("rejects traversal and odd keys", () => {
    for (const bad of ["../x", "a/../b", "/abs", "a//b", "a/./b", "", "a\\b", "a b"]) {
      expect(() => assertSafeKey(bad), bad).toThrow();
    }
    expect(assertSafeKey("users/u/documents/d/source")).toBe("users/u/documents/d/source");
  });

  it("local storage round-trips and deletes idempotently", async () => {
    const s = tempStorage();
    await s.init();
    await s.put("a/b.txt", Buffer.from("hi"));
    expect((await s.get("a/b.txt")).toString()).toBe("hi");
    await s.delete("a/b.txt");
    await s.delete("a/b.txt");
    await expect(s.get("a/b.txt")).rejects.toThrow();
  });
});
