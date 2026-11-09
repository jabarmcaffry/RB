ALTER TABLE user_accounts
  ADD COLUMN birth_date date,
  ADD COLUMN birth_date_corrected_at timestamptz;
