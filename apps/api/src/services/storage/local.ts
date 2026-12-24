import { mkdir, readFile, rm, stat, writeFile, rename } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { assertSafeKey, type ObjectStorage } from "./types.js";

/** Filesystem storage for development and tests only (refused in production by env validation). */
export class LocalStorage implements ObjectStorage {
  readonly driver = "local" as const;
  readonly #root: string;

  constructor(rootDir: string) {
    this.#root = path.resolve(rootDir);
  }

  #path(key: string): string {
    const full = path.resolve(this.#root, assertSafeKey(key));
    if (!full.startsWith(this.#root + path.sep)) throw new TypeError("Invalid storage key");
    return full;
  }

  async put(key: string, body: Buffer, _contentType?: string): Promise<void> {
    const target = this.#path(key);
    await mkdir(path.dirname(target), { recursive: true });
    // Write-then-rename so readers never see a partial file.
    const tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, body);
    await rename(tmp, target);
  }

  async get(key: string): Promise<Buffer> {
    return readFile(this.#path(key));
  }

  async delete(key: string): Promise<void> {
    await rm(this.#path(key), { force: true });
  }

  async ping(): Promise<void> {
    await stat(this.#root);
  }

  async init(): Promise<void> {
    await mkdir(this.#root, { recursive: true });
  }
}
