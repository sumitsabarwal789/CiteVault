import type { Db } from "../db/pool.js";
import { assertUuid, requireScope, type TenantScope } from "../lib/tenant.js";

export type DocumentStatus = "pending" | "processing" | "ready" | "failed";

export interface DocumentRow {
  id: string;
  title: string;
  mimeType: string;
  byteSize: number;
  status: DocumentStatus;
  error: string | null;
  pageCount: number | null;
  createdAt: Date;
  updatedAt: Date;
}

const DOCUMENT_COLUMNS = `
  id, title, mime_type AS "mimeType", byte_size::float8 AS "byteSize", status, error,
  page_count AS "pageCount", created_at AS "createdAt", updated_at AS "updatedAt"`;

export interface ListDocumentsOptions {
  status?: DocumentStatus;
  limit: number;
  /** Keyset cursor: return documents created strictly before this time. */
  before?: Date;
}

/** Lists the scoped user's documents, newest first. */
export async function listDocuments(db: Db, scope: TenantScope, opts: ListDocumentsOptions): Promise<DocumentRow[]> {
  const userId = requireScope(scope);
  const { rows } = await db.query<DocumentRow>(
    `SELECT ${DOCUMENT_COLUMNS}
       FROM documents
      WHERE user_id = $1
        AND ($2::text IS NULL OR status = $2)
        AND ($3::timestamptz IS NULL OR created_at < $3)
      ORDER BY created_at DESC
      LIMIT $4`,
    [userId, opts.status ?? null, opts.before ?? null, opts.limit],
  );
  return rows;
}

/** Returns one document only if it belongs to the scoped user; otherwise null. */
export async function getDocument(db: Db, scope: TenantScope, docId: string): Promise<DocumentRow | null> {
  const userId = requireScope(scope);
  const id = assertUuid(docId, "docId");
  const { rows } = await db.query<DocumentRow>(
    `SELECT ${DOCUMENT_COLUMNS} FROM documents WHERE user_id = $1 AND id = $2`,
    [userId, id],
  );
  return rows[0] ?? null;
}

export interface CreateDocumentInput {
  title: string;
  mimeType: string;
  byteSize: number;
  storageKey?: string | null;
  sha256?: string | null;
}

/** Creates a document owned by the scoped user. The owner is never caller-supplied. */
export async function createDocument(db: Db, scope: TenantScope, input: CreateDocumentInput): Promise<DocumentRow> {
  const userId = requireScope(scope);
  const { rows } = await db.query<DocumentRow>(
    `INSERT INTO documents (user_id, title, mime_type, byte_size, storage_key, sha256)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${DOCUMENT_COLUMNS}`,
    [userId, input.title, input.mimeType, input.byteSize, input.storageKey ?? null, input.sha256 ?? null],
  );
  const row = rows[0];
  if (!row) throw new Error("INSERT ... RETURNING produced no row");
  return row;
}

/** Deletes a document (and its chunks via FK cascade) if owned by the scoped user. */
export async function deleteDocument(db: Db, scope: TenantScope, docId: string): Promise<boolean> {
  const userId = requireScope(scope);
  const id = assertUuid(docId, "docId");
  const { rowCount } = await db.query("DELETE FROM documents WHERE user_id = $1 AND id = $2", [userId, id]);
  return rowCount === 1;
}
