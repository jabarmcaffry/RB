ALTER TABLE email_action_tokens
  ADD COLUMN IF NOT EXISTS target_email text;

ALTER TABLE email_action_tokens
  DROP CONSTRAINT IF EXISTS email_action_tokens_purpose_check,
  ADD CONSTRAINT email_action_tokens_purpose_check
    CHECK (purpose IN ('verify_email','reset_password','change_email'));

CREATE UNIQUE INDEX IF NOT EXISTS email_action_tokens_pending_email_idx
  ON email_action_tokens (lower(target_email))
  WHERE purpose='change_email' AND used_at IS NULL;

CREATE TABLE IF NOT EXISTS account_deletion_requests (
  account_id uuid PRIMARY KEY REFERENCES user_accounts(id) ON DELETE CASCADE,
  requested_at timestamptz NOT NULL DEFAULT now(),
  scheduled_for timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','completed')),
  processing_at timestamptz,
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS account_deletion_requests_due_idx
  ON account_deletion_requests (scheduled_for)
  WHERE status='pending';
