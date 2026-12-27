import type { Db } from "../../db/pool.js";
import { assertSafeKey, type ObjectStorage } from "./types.js";

/** Keeps files in the database. Fine for a few users with small files; use S3 for more. */
export class PostgresStorage implements ObjectStorage {
  readonly driver = "postgres" as const;
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.#db.query(
      `INSERT INTO stored_files (key, content_type, bytes) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO UPDATE SET content_type = EXCLUDED.content_type, bytes = EXCLUDED.bytes`,
      [assertSafeKey(key), contentType, body],
    );
  }

  async get(key: string): Promise<Buffer> {
    const { rows } = await this.#db.query<{ bytes: Buffer }>("SELECT bytes FROM stored_files WHERE key = $1", [assertSafeKey(key)]);
    if (!rows[0]) throw new Error("Stored file not found");
    return rows[0].bytes;
  }

  async delete(key: string): Promise<void> {
    await this.#db.query("DELETE FROM stored_files WHERE key = $1", [assertSafeKey(key)]);
  }

  /** Fails if the migration that adds the table hasn't run. */
  async ping(): Promise<void> {
    await this.#db.query("SELECT 1 FROM stored_files LIMIT 1");
  }

  async init(): Promise<void> {
    await this.ping();
  }
}
