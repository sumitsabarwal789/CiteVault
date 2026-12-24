/** An ingestion failure that retrying will not fix (bad file, no text). */
export class IngestPermanentError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "IngestPermanentError";
  }
}
