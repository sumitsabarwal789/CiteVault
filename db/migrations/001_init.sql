-- 001_init.sql: core schema for the RAG document assistant.
-- Applied once by apps/api/src/db/migrate.ts inside a transaction.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Keeps updated_at current on any UPDATE.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- users
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text NOT NULL,
  display_name text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_not_blank CHECK (length(trim(email)) > 0)
);

CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));

CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- documents
-- ---------------------------------------------------------------------------
CREATE TABLE documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title        text NOT NULL,
  mime_type    text NOT NULL,
  byte_size    bigint NOT NULL CHECK (byte_size >= 0),
  storage_key  text,              -- object storage key; NULL until upload is wired
  sha256       text,              -- content hash for dedupe
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  error        text,
  page_count   integer CHECK (page_count IS NULL OR page_count >= 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  -- Target for the composite FK from document_chunks, so a chunk can never
  -- belong to a different user than its document.
  CONSTRAINT documents_id_user_id_key UNIQUE (id, user_id)
);

CREATE INDEX documents_user_status_created_idx
  ON documents (user_id, status, created_at DESC);

CREATE TRIGGER documents_set_updated_at
  BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- document_chunks
-- ---------------------------------------------------------------------------
CREATE TABLE document_chunks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id       uuid NOT NULL,
  user_id      uuid NOT NULL,
  chunk_index  integer NOT NULL CHECK (chunk_index >= 0),
  content      text NOT NULL,
  token_count  integer CHECK (token_count IS NULL OR token_count >= 0),
  page_number  integer CHECK (page_number IS NULL OR page_number >= 1),
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  tsv          tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
  embedding    vector(1536),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_chunks_doc_fk
    FOREIGN KEY (doc_id, user_id) REFERENCES documents (id, user_id) ON DELETE CASCADE,
  CONSTRAINT document_chunks_doc_chunk_key UNIQUE (doc_id, chunk_index)
);

CREATE INDEX document_chunks_user_doc_idx ON document_chunks (user_id, doc_id);
CREATE INDEX document_chunks_tsv_idx ON document_chunks USING gin (tsv);
CREATE INDEX document_chunks_embedding_hnsw_idx
  ON document_chunks USING hnsw (embedding vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- usage_logs
-- ---------------------------------------------------------------------------
CREATE TABLE usage_logs (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id            uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  doc_id             uuid REFERENCES documents (id) ON DELETE SET NULL,
  operation          text NOT NULL CHECK (operation IN ('embed', 'chat', 'ingest', 'search')),
  provider           text NOT NULL,
  model              text,
  prompt_tokens      integer NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens  integer NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  latency_ms         integer CHECK (latency_ms IS NULL OR latency_ms >= 0),
  success            boolean NOT NULL DEFAULT true,
  metadata           jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX usage_logs_user_created_idx ON usage_logs (user_id, created_at DESC);
