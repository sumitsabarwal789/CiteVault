-- 003_password_auth.sql: email + password sign-in alongside OAuth.
-- NULL for accounts that only sign in through GitHub/Google.
ALTER TABLE users ADD COLUMN password_hash text;
ALTER TABLE users ADD CONSTRAINT users_password_hash_format
  CHECK (password_hash IS NULL OR password_hash LIKE 'scrypt$%');
