-- 005_stored_files.sql: uploaded files, when STORAGE_DRIVER=postgres.
-- For small deployments, such as Vercel, that have no separate object storage.
CREATE TABLE stored_files (
  key          text PRIMARY KEY,
  content_type text NOT NULL,
  bytes        bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
