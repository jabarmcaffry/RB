-- Preserve access already granted to existing accounts. All new registrations
-- start on the waitlist, independently of moderation/enforcement status.
ALTER TABLE user_accounts ADD COLUMN beta_access text NOT NULL DEFAULT 'approved'
  CHECK (beta_access IN ('pending','approved'));
ALTER TABLE user_accounts ALTER COLUMN beta_access SET DEFAULT 'pending';
ALTER TABLE user_accounts ADD COLUMN beta_approved_at timestamptz;
UPDATE user_accounts SET beta_access='pending' WHERE email_verified_at IS NULL;
UPDATE user_accounts SET beta_approved_at=created_at WHERE beta_access='approved';
CREATE INDEX user_accounts_beta_waitlist_idx ON user_accounts(beta_access,created_at,id);
