/** Errors with an HTTP status that are safe to show to clients. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const unauthorized = (message = "Authentication required") => new HttpError(401, "UNAUTHORIZED", message);
export const notFound = (message = "Not found") => new HttpError(404, "NOT_FOUND", message);

/** Raised by LLM adapters for misconfiguration or upstream failures. */
export class LlmError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "LlmError";
  }
}
