ALTER TABLE user_accounts
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_version text,
  ADD COLUMN IF NOT EXISTS two_step_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS login_email_challenges (
  id text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  code_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  resend_after timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS login_email_challenges_account_idx
  ON login_email_challenges(account_id,created_at DESC);

CREATE TABLE IF NOT EXISTS inbound_email_auto_replies (
  email_id text PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now(),
  replied_at timestamptz
);
