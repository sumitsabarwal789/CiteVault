import { extractText, getDocumentProxy } from "unpdf";
import { IngestPermanentError } from "./errors.js";

export const SUPPORTED_MIME_TYPES = ["application/pdf", "text/plain", "text/markdown"] as const;
export type SupportedMime = (typeof SUPPORTED_MIME_TYPES)[number];

export interface ExtractedPage {
  /** 1-based page number for paged formats; null for plain text. */
  pageNumber: number | null;
  text: string;
}

const PDF_MAGIC = Buffer.from("%PDF-");

/**
 * Decides the document type from its bytes, using the filename only to tell
 * Markdown from plain text. The client's declared Content-Type is not trusted.
 * Returns null for anything unsupported.
 */
export function detectMime(filename: string, bytes: Buffer): SupportedMime | null {
  if (bytes.subarray(0, 1024).includes(PDF_MAGIC)) return "application/pdf";
  if (!isUtf8Text(bytes)) return null;
  return /\.(md|markdown)$/i.test(filename) ? "text/markdown" : "text/plain";
}

function isUtf8Text(bytes: Buffer): boolean {
  if (bytes.length === 0) return false;
  if (bytes.includes(0)) return false; // NUL bytes: binary
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export async function extractPages(bytes: Buffer, mime: string): Promise<ExtractedPage[]> {
  switch (mime) {
    case "application/pdf":
      return extractPdf(bytes);
    case "text/plain":
    case "text/markdown": {
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch (err) {
        throw new IngestPermanentError("File is not valid UTF-8 text", { cause: err });
      }
      return [{ pageNumber: null, text: text.replace(/^\uFEFF/, "") }];
    }
    default:
      throw new IngestPermanentError(`Unsupported document type: ${mime}`);
  }
}

async function extractPdf(bytes: Buffer): Promise<ExtractedPage[]> {
  let pages: string[];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const result = await extractText(pdf, { mergePages: false });
    pages = result.text;
  } catch (err) {
    const name = (err as Error).name;
    const reason = name === "PasswordException" ? "PDF is password-protected" : "PDF could not be parsed";
    throw new IngestPermanentError(reason, { cause: err });
  }
  return pages.map((text, i) => ({ pageNumber: i + 1, text }));
}
