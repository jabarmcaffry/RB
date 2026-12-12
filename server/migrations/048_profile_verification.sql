ALTER TABLE user_accounts
  ADD COLUMN IF NOT EXISTS profile_verified_at timestamptz;
