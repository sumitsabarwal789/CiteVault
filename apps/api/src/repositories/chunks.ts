import type { Db } from "../db/pool.js";
import { assertUuid, requireScope, type TenantScope } from "../lib/tenant.js";
import { toVectorLiteral } from "../services/retrieval/vector.js";

export interface ChunkInput {
  chunkIndex: number;
  content: string;
  tokenCount?: number | null;
  pageNumber?: number | null;
  metadata?: Record<string, unknown>;
  embedding?: number[] | null;
}

/**
 * Inserts chunks for a document the scoped user owns. The INSERT ... SELECT
 * only produces rows when (docId, userId) matches a document, and the
 * composite FK on document_chunks enforces the same at the schema level.
 * Returns the number of chunks written.
 */
export async function insertChunks(
  db: Db,
  scope: TenantScope,
  docId: string,
  chunks: ChunkInput[],
  embeddingDim: number,
): Promise<number> {
  const userId = requireScope(scope);
  const id = assertUuid(docId, "docId");
  if (chunks.length === 0) return 0;

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const owned = await client.query("SELECT 1 FROM documents WHERE id = $1 AND user_id = $2 FOR UPDATE", [id, userId]);
    if (owned.rowCount !== 1) throw new Error("Document not found for this user");

    let written = 0;
    for (const c of chunks) {
      const res = await client.query(
        `INSERT INTO document_chunks
           (doc_id, user_id, chunk_index, content, token_count, page_number, metadata, embedding)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::vector)`,
        [
          id,
          userId,
          c.chunkIndex,
          c.content,
          c.tokenCount ?? null,
          c.pageNumber ?? null,
          JSON.stringify(c.metadata ?? {}),
          c.embedding ? toVectorLiteral(c.embedding, embeddingDim) : null,
        ],
      );
      written += res.rowCount ?? 0;
    }
    await client.query("COMMIT");
    return written;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
