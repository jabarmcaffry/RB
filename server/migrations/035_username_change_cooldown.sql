ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS username_changed_at timestamptz;
