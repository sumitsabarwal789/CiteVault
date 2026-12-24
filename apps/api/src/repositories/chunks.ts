import type { Db } from "../db/pool.js";
import { assertUuid, requireScope, type TenantScope } from "../lib/tenant.js";
import { toVectorLiteral } from "../services/retrieval/vector.js";

export interface ChunkInput {
  chunkIndex: number;
  content: string;
  tokenCount?: number | null;
  pageNumber?: number | null;
  metadata?: Record<string, unknown>;
  embedding?: readonly number[] | null;
}

export interface WriteChunksOptions {
  /** Delete the document's existing chunks first (re-ingest), in the same transaction. */
  replace?: boolean;
}

/**
 * Writes chunks for a document the scoped user owns, as one multi-row INSERT
 * over unnest()ed array parameters (no SQL is built from data). Ownership is
 * checked under a row lock, and the composite FK on document_chunks enforces
 * it again at the schema level. Returns the number of chunks written.
 */
export async function insertChunks(
  db: Db,
  scope: TenantScope,
  docId: string,
  chunks: readonly ChunkInput[],
  embeddingDim: number,
  options: WriteChunksOptions = {},
): Promise<number> {
  const userId = requireScope(scope);
  const id = assertUuid(docId, "docId");
  if (chunks.length === 0 && !options.replace) return 0;

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const owned = await client.query("SELECT 1 FROM documents WHERE id = $1 AND user_id = $2 FOR UPDATE", [id, userId]);
    if (owned.rowCount !== 1) throw new Error("Document not found for this user");

    if (options.replace) {
      await client.query("DELETE FROM document_chunks WHERE doc_id = $1 AND user_id = $2", [id, userId]);
    }

    let written = 0;
    // Bound each statement's payload; ~200 chunks x 1536 floats is a few MB.
    for (let i = 0; i < chunks.length; i += 200) {
      const batch = chunks.slice(i, i + 200);
      const res = await client.query(
        `INSERT INTO document_chunks
           (doc_id, user_id, chunk_index, content, token_count, page_number, metadata, embedding)
         SELECT $1, $2, t.chunk_index, t.content, t.token_count, t.page_number, t.metadata::jsonb, t.embedding::vector
           FROM unnest($3::int[], $4::text[], $5::int[], $6::int[], $7::text[], $8::text[])
                AS t(chunk_index, content, token_count, page_number, metadata, embedding)`,
        [
          id,
          userId,
          batch.map((c) => c.chunkIndex),
          batch.map((c) => c.content),
          batch.map((c) => c.tokenCount ?? null),
          batch.map((c) => c.pageNumber ?? null),
          batch.map((c) => JSON.stringify(c.metadata ?? {})),
          batch.map((c) => (c.embedding ? toVectorLiteral(c.embedding, embeddingDim) : null)),
        ],
      );
      written += res.rowCount ?? 0;
    }
    await client.query("COMMIT");
    return written;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function countChunks(db: Db, scope: TenantScope, docId: string): Promise<number> {
  const userId = requireScope(scope);
  const id = assertUuid(docId, "docId");
  const { rows } = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM document_chunks WHERE user_id = $1 AND doc_id = $2",
    [userId, id],
  );
  return rows[0]?.n ?? 0;
}
