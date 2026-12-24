-- 002_oauth_identities.sql: external sign-in identities (GitHub, Google).
-- A user may link several identities; each (provider, provider_user_id) maps to one user.

ALTER TABLE users ADD COLUMN avatar_url text;

CREATE TABLE user_identities (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider          text NOT NULL CHECK (provider IN ('github', 'google')),
  provider_user_id  text NOT NULL CHECK (length(provider_user_id) > 0),
  email             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  last_login_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_identities_provider_subject_key UNIQUE (provider, provider_user_id)
);

CREATE INDEX user_identities_user_idx ON user_identities (user_id);
