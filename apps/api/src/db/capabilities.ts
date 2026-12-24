import type { Db } from "./pool.js";

export interface DbCapabilities {
  pgvectorVersion: string;
  /** pgvector >= 0.8 supports hnsw.iterative_scan for filtered ANN queries. */
  iterativeScan: boolean;
  /** Declared width of document_chunks.embedding (vector(N)). */
  embeddingDim: number;
}

const cache = new WeakMap<Db, Promise<DbCapabilities>>();

function versionAtLeast(version: string, major: number, minor: number): boolean {
  const [maj = 0, min = 0] = version.split(".").map((n) => Number.parseInt(n, 10));
  return maj > major || (maj === major && min >= minor);
}

async function detect(db: Db): Promise<DbCapabilities> {
  const { rows } = await db.query<{ version: string | null; dim: number | null }>(
    `SELECT (SELECT extversion FROM pg_extension WHERE extname = 'vector') AS version,
            (SELECT a.atttypmod FROM pg_attribute a
              WHERE a.attrelid = to_regclass('public.document_chunks')
                AND a.attname = 'embedding' AND NOT a.attisdropped) AS dim`,
  );
  const row = rows[0];
  if (!row?.version) throw new Error("pgvector extension is not installed; run migrations");
  if (row.dim == null || row.dim <= 0) throw new Error("document_chunks.embedding not found; run migrations");
  return { pgvectorVersion: row.version, iterativeScan: versionAtLeast(row.version, 0, 8), embeddingDim: row.dim };
}

/** Detected once per pool and cached; a failed detection is retried on next call. */
export function getDbCapabilities(db: Db): Promise<DbCapabilities> {
  let p = cache.get(db);
  if (!p) {
    p = detect(db);
    cache.set(db, p);
    p.catch(() => cache.delete(db));
  }
  return p;
}

/** Fails startup when EMBEDDING_DIM and the schema disagree, instead of failing on first insert. */
export async function assertEmbeddingDim(db: Db, expected: number): Promise<DbCapabilities> {
  const caps = await getDbCapabilities(db);
  if (caps.embeddingDim !== expected) {
    throw new Error(
      `EMBEDDING_DIM=${expected} but document_chunks.embedding is vector(${caps.embeddingDim}). ` +
        "Change them together: add a migration that alters the column and rebuilds the HNSW index.",
    );
  }
  return caps;
}
