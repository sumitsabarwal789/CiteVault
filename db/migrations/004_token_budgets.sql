-- 004_token_budgets.sql: tokens spent or reserved per user per UTC day.
-- usage_logs stays the detailed record; this row is what the daily caps check,
-- because one conditional upsert is safe when requests arrive in parallel.
CREATE TABLE token_budgets (
  user_id  uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day      date NOT NULL,
  kind     text NOT NULL CHECK (kind IN ('embedding', 'generation')),
  tokens   bigint NOT NULL DEFAULT 0 CHECK (tokens >= 0),
  PRIMARY KEY (user_id, day, kind)
);
