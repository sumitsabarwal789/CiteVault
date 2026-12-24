import { z } from "zod";
import { getDbCapabilities } from "../../db/capabilities.js";
import type { Db } from "../../db/pool.js";
import { assertUuid, requireScope, type TenantScope } from "../../lib/tenant.js";
import { toVectorLiteral } from "./vector.js";

export interface HybridSearchParams {
  /** Required: the document to search within. Cross-document search is not offered. */
  docId: string;
  /** Raw user query, used for full-text matching (parsed by websearch_to_tsquery). */
  queryText: string;
  /** Embedding of `queryText`, from the same model used at ingest. */
  queryEmbedding: readonly number[];
  /** Results to return after fusion. Default 8. */
  limit?: number;
  /** Candidates taken from each ranker before fusion. Default 40. */
  candidatePool?: number;
  /** RRF damping constant k in 1 / (k + rank). Default 60. */
  rrfK?: number;
}

export interface HybridSearchHit {
  chunkId: string;
  docId: string;
  chunkIndex: number;
  content: string;
  pageNumber: number | null;
  score: number;
  /** 1-based rank in the vector ranker, or null if not retrieved by it. */
  semanticRank: number | null;
  /** 1-based rank in the full-text ranker, or null if not retrieved by it. */
  lexicalRank: number | null;
}

const optionsSchema = z.object({
  queryText: z.string().trim().min(1).max(2_000),
  limit: z.number().int().min(1).max(50).default(8),
  candidatePool: z.number().int().min(1).max(200).default(40),
  rrfK: z.number().int().min(1).max(1_000).default(60),
});

/*
 * Reciprocal Rank Fusion over two rankers, both restricted to one user's one
 * document:
 *   semantic: cosine distance on the HNSW index
 *   lexical:  ts_rank_cd on the generated English tsvector (GIN index)
 * score = sum over rankers of 1 / (k + rank). Every value is a bound parameter;
 * the SQL text is constant.
 *
 *   $1 user_id  $2 doc_id  $3 query embedding  $4 query text
 *   $5 candidate pool  $6 rrf k  $7 final limit
 */
const HYBRID_SEARCH_SQL = `
WITH semantic AS (
  SELECT id, row_number() OVER (ORDER BY embedding <=> $3::vector) AS rank
    FROM document_chunks
   WHERE user_id = $1 AND doc_id = $2 AND embedding IS NOT NULL
   ORDER BY embedding <=> $3::vector
   LIMIT $5
),
lexical AS (
  SELECT c.id, row_number() OVER (ORDER BY ts_rank_cd(c.tsv, q.query) DESC, c.chunk_index) AS rank
    FROM document_chunks c
   CROSS JOIN websearch_to_tsquery('english', $4) AS q(query)
   WHERE c.user_id = $1 AND c.doc_id = $2 AND c.tsv @@ q.query
   ORDER BY ts_rank_cd(c.tsv, q.query) DESC, c.chunk_index
   LIMIT $5
),
fused AS (
  SELECT COALESCE(s.id, l.id) AS id,
         COALESCE(1.0 / ($6 + s.rank), 0) + COALESCE(1.0 / ($6 + l.rank), 0) AS score,
         s.rank AS semantic_rank,
         l.rank AS lexical_rank
    FROM semantic s
    FULL OUTER JOIN lexical l ON l.id = s.id
)
SELECT c.id            AS "chunkId",
       c.doc_id        AS "docId",
       c.chunk_index   AS "chunkIndex",
       c.content,
       c.page_number   AS "pageNumber",
       f.score::float8 AS score,
       f.semantic_rank::int AS "semanticRank",
       f.lexical_rank::int  AS "lexicalRank"
  FROM fused f
  JOIN document_chunks c ON c.id = f.id AND c.user_id = $1 AND c.doc_id = $2
 ORDER BY f.score DESC, c.chunk_index
 LIMIT $7`;

/**
 * Hybrid (vector + full-text) search within a single document owned by the
 * scoped user, fused with RRF.
 */
export async function hybridSearch(
  db: Db,
  scope: TenantScope,
  params: HybridSearchParams,
  embeddingDim: number,
): Promise<HybridSearchHit[]> {
  const userId = requireScope(scope);
  const docId = assertUuid(params.docId, "docId");
  const opts = optionsSchema.parse({
    queryText: params.queryText,
    limit: params.limit,
    candidatePool: params.candidatePool,
    rrfK: params.rrfK,
  });
  const vector = toVectorLiteral(params.queryEmbedding, embeddingDim);

  const caps = await getDbCapabilities(db);
  const client = await db.connect();
  try {
    await client.query("BEGIN READ ONLY");
    // The HNSW index is global, so the user/doc filter applies after the graph
    // walk; without help a selective filter returns a short list.
    if (caps.iterativeScan) {
      // pgvector >= 0.8: keep walking until enough rows pass the filter.
      await client.query("SET LOCAL hnsw.iterative_scan = relaxed_order");
    } else {
      // Older pgvector: widen the candidate list instead (default 40).
      await client.query("SET LOCAL hnsw.ef_search = 400");
    }
    const { rows } = await client.query<HybridSearchHit>(HYBRID_SEARCH_SQL, [
      userId,
      docId,
      vector,
      opts.queryText,
      opts.candidatePool,
      opts.rrfK,
      opts.limit,
    ]);
    await client.query("COMMIT");
    return rows;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
