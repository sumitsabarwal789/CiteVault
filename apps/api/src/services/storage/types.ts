export interface ObjectStorage {
  readonly driver: "s3" | "postgres" | "local";
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  /** Idempotent: deleting a missing key succeeds. */
  delete(key: string): Promise<void>;
  /** Cheap reachability check for /health. */
  ping(): Promise<void>;
  /** Startup hook: create the bucket/dir if configured to. */
  init(): Promise<void>;
}

const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,1023}$/;

/** Rejects keys that could escape a prefix (`..`, leading `/`, odd characters). */
export function assertSafeKey(key: string): string {
  if (!KEY_RE.test(key) || key.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) {
    throw new TypeError("Invalid storage key");
  }
  return key;
}
