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

/** Internal shape that includes the storage key; never returned to clients. */
export interface DocumentForIngest extends DocumentRow {
  storageKey: string | null;
}

const DOCUMENT_COLUMNS = `
  id, title, mime_type AS "mimeType", byte_size::float8 AS "byteSize", status, error,
  page_count AS "pageCount", created_at AS "createdAt", updated_at AS "updatedAt"`;

export interface ListDocumentsOptions {
  status?: DocumentStatus | undefined;
  limit: number;
  /** Keyset cursor: return documents created strictly before this time. */
  before?: Date | undefined;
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
  const { rows } = await db.query<DocumentRow>(`SELECT ${DOCUMENT_COLUMNS} FROM documents WHERE user_id = $1 AND id = $2`, [
    userId,
    id,
  ]);
  return rows[0] ?? null;
}

export async function getDocumentForIngest(db: Db, scope: TenantScope, docId: string): Promise<DocumentForIngest | null> {
  const userId = requireScope(scope);
  const id = assertUuid(docId, "docId");
  const { rows } = await db.query<DocumentForIngest>(
    `SELECT ${DOCUMENT_COLUMNS}, storage_key AS "storageKey" FROM documents WHERE user_id = $1 AND id = $2`,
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

export async function setDocumentStorageKey(db: Db, scope: TenantScope, docId: string, storageKey: string): Promise<boolean> {
  const userId = requireScope(scope);
  const id = assertUuid(docId, "docId");
  const { rowCount } = await db.query("UPDATE documents SET storage_key = $3 WHERE user_id = $1 AND id = $2", [
    userId,
    id,
    storageKey,
  ]);
  return rowCount === 1;
}

export interface StatusUpdate {
  error?: string | null;
  pageCount?: number | null;
}

/** Updates processing status for a document the scoped user owns. Returns false if it no longer exists. */
export async function setDocumentStatus(
  db: Db,
  scope: TenantScope,
  docId: string,
  status: DocumentStatus,
  update: StatusUpdate = {},
): Promise<boolean> {
  const userId = requireScope(scope);
  const id = assertUuid(docId, "docId");
  const { rowCount } = await db.query(
    `UPDATE documents
        SET status = $3,
            error = $4,
            page_count = COALESCE($5, page_count)
      WHERE user_id = $1 AND id = $2`,
    [userId, id, status, update.error ?? null, update.pageCount ?? null],
  );
  return rowCount === 1;
}

/**
 * Marks documents that stopped halfway as failed, for hosts where processing can be cut off.
 * Covers every user, so it's for startup only. No function there runs longer than 10 minutes.
 */
export async function failInterruptedDocuments(db: Db): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE documents
        SET status = 'failed', error = 'Processing was interrupted. Delete this document and upload it again'
      WHERE status IN ('pending', 'processing') AND updated_at < now() - interval '10 minutes'`,
  );
  return rowCount ?? 0;
}

/**
 * Deletes a document (chunks cascade) if owned by the scoped user.
 * Returns its storage key so the caller can remove the object, or null if nothing was deleted.
 */
export async function deleteDocument(db: Db, scope: TenantScope, docId: string): Promise<{ storageKey: string | null } | null> {
  const userId = requireScope(scope);
  const id = assertUuid(docId, "docId");
  const { rows } = await db.query<{ storageKey: string | null }>(
    `DELETE FROM documents WHERE user_id = $1 AND id = $2 RETURNING storage_key AS "storageKey"`,
    [userId, id],
  );
  return rows[0] ?? null;
}
