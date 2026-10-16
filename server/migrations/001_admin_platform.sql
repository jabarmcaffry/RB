-- Rebur moderation/control-plane schema foundation.
-- Apply through a reviewed migration using a DDL-only Neon role. The SPA does not use this schema.

CREATE TABLE IF NOT EXISTS admin_principals (
  subject text PRIMARY KEY,
  email text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_principals_email_lower_idx ON admin_principals (lower(email));

CREATE TABLE IF NOT EXISTS admin_role_grants (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subject text NOT NULL REFERENCES admin_principals(subject),
  role text NOT NULL CHECK (role IN ('moderator', 'restricted_reviewer', 'enforcement', 'auditor', 'admin')),
  granted_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_role_grants_active_unique_idx ON admin_role_grants(subject, role) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS admin_role_grants_subject_history_idx ON admin_role_grants(subject, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash bytea PRIMARY KEY,
  subject text NOT NULL REFERENCES admin_principals(subject),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS admin_sessions_subject_active_idx ON admin_sessions(subject, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS user_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE,
  display_name text NOT NULL DEFAULT '',
  email text UNIQUE,
  password_hash text,
  email_verified_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'warned', 'suspended', 'banned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT '';
ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS user_accounts_username_lower_idx ON user_accounts (lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS user_accounts_email_lower_idx ON user_accounts (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS public_sessions (
  token_hash bytea PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS public_sessions_active_idx ON public_sessions(account_id,expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS email_action_tokens (
  token_hash bytea PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify_email','reset_password')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS email_action_tokens_account_idx ON email_action_tokens(account_id,purpose,expires_at) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key_hash bytea PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_rate_limits_cleanup_idx ON auth_rate_limits(updated_at);

CREATE TABLE IF NOT EXISTS media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES user_accounts(id),
  quarantine_key text NOT NULL UNIQUE,
  derivative_key text UNIQUE,
  content_type text NOT NULL,
  byte_size bigint CHECK (byte_size IS NULL OR byte_size >= 0),
  sha256 bytea,
  state text NOT NULL DEFAULT 'requested' CHECK (state IN ('requested', 'uploaded', 'processing', 'processed', 'held', 'published', 'rejected', 'failed')),
  required_checks_complete boolean NOT NULL DEFAULT false,
  fast_start_verified_at timestamptz,
  processing_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_assets_state_created_idx ON media_assets(state, created_at);

CREATE TABLE IF NOT EXISTS moderation_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  target_kind text NOT NULL CHECK (target_kind IN ('post', 'reply', 'profile', 'image', 'video', 'upload')),
  target_id uuid NOT NULL,
  account_id uuid REFERENCES user_accounts(id),
  media_id uuid REFERENCES media_assets(id),
  source text NOT NULL,
  reason_code text NOT NULL,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewing', 'escalated', 'resolved')),
  outcome text CHECK (outcome IN ('approved', 'rejected', 'escalated')),
  publication_state text NOT NULL DEFAULT 'held' CHECK (publication_state IN ('held', 'published', 'removed')),
  restricted boolean NOT NULL DEFAULT false,
  assigned_subject text REFERENCES admin_principals(subject),
  reason text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CHECK (publication_state <> 'published' OR (status = 'resolved' AND outcome = 'approved'))
);
CREATE INDEX IF NOT EXISTS moderation_cases_queue_idx ON moderation_cases(status, priority, created_at);
CREATE INDEX IF NOT EXISTS moderation_cases_restricted_idx ON moderation_cases(created_at DESC) WHERE restricted;
CREATE INDEX IF NOT EXISTS moderation_cases_account_idx ON moderation_cases(account_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS moderation_cases_open_user_report_unique_idx ON moderation_cases(target_kind,target_id,source,reason_code) WHERE source='user_report' AND status <> 'resolved';

-- Public post text is stored separately from restricted case metadata. This table is
-- populated only by authenticated application writes; restricted content never goes here.
CREATE TABLE IF NOT EXISTS moderation_text_targets (
  target_kind text NOT NULL CHECK (target_kind IN ('post', 'reply', 'profile')),
  target_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (target_kind, target_id)
);

CREATE TABLE IF NOT EXISTS public_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES user_accounts(id),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  audience text NOT NULL DEFAULT 'everyone' CHECK (audience IN ('everyone','followers')),
  ai_assisted boolean NOT NULL DEFAULT false,
  publication_state text NOT NULL DEFAULT 'held' CHECK (publication_state IN ('held','published','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX IF NOT EXISTS public_posts_public_feed_idx ON public_posts(published_at DESC) WHERE publication_state='published';

CREATE TABLE IF NOT EXISTS detector_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES moderation_cases(id),
  provider text NOT NULL CHECK (provider IN ('openai', 'google_content_safety', 'csai_match', 'upload_processor')),
  model_version text,
  state text NOT NULL CHECK (state IN ('pending', 'passed', 'flagged', 'failed')),
  required boolean NOT NULL DEFAULT true,
  category_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_code text,
  safe_summary text,
  attempt integer NOT NULL DEFAULT 1 CHECK (attempt > 0),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, provider, model_version, attempt)
);
CREATE INDEX IF NOT EXISTS detector_runs_case_idx ON detector_runs(case_id, created_at);
CREATE INDEX IF NOT EXISTS detector_runs_failed_idx ON detector_runs(created_at) WHERE state IN ('pending', 'failed');

CREATE TABLE IF NOT EXISTS grouped_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_kind text NOT NULL CHECK (target_kind IN ('post', 'reply', 'profile', 'image', 'video')),
  target_id uuid NOT NULL,
  category text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'assigned', 'resolved', 'escalated')),
  assigned_subject text REFERENCES admin_principals(subject),
  case_id uuid REFERENCES moderation_cases(id),
  resolution text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (target_kind, target_id, category)
);

CREATE TABLE IF NOT EXISTS user_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES grouped_reports(id),
  reporter_account_id uuid REFERENCES user_accounts(id),
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_reports_group_idx ON user_reports(group_id, created_at);

CREATE TABLE IF NOT EXISTS enforcement_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES user_accounts(id),
  case_id uuid REFERENCES moderation_cases(id),
  action text NOT NULL CHECK (action IN ('warn', 'suspend', 'ban', 'reverse')),
  reason text NOT NULL,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  created_by text NOT NULL REFERENCES admin_principals(subject),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS enforcement_account_history_idx ON enforcement_actions(account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS enforcement_appeals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action_id uuid NOT NULL REFERENCES enforcement_actions(id),
  account_id uuid NOT NULL REFERENCES user_accounts(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'upheld', 'reversed', 'escalated')),
  appeal_text text NOT NULL,
  reviewer_subject text REFERENCES admin_principals(subject),
  decision_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS enforcement_appeals_queue_idx ON enforcement_appeals(status, created_at);

CREATE TABLE IF NOT EXISTS restricted_case_metadata (
  case_id uuid PRIMARY KEY REFERENCES moderation_cases(id),
  workflow text NOT NULL,
  reporting_deadline timestamptz,
  preservation_state text NOT NULL DEFAULT 'not_required' CHECK (preservation_state IN ('not_required', 'pending', 'preserved', 'failed', 'released')),
  retention_until timestamptz,
  external_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_subject text,
  event_type text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  request_id text NOT NULL,
  reason text,
  previous_value jsonb,
  new_value jsonb,
  restricted_access boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_events_entity_idx ON audit_events(entity_type, entity_id, id DESC);
CREATE INDEX IF NOT EXISTS audit_events_actor_idx ON audit_events(actor_subject, id DESC);
CREATE INDEX IF NOT EXISTS audit_events_restricted_idx ON audit_events(id DESC) WHERE restricted_access;

CREATE OR REPLACE FUNCTION prevent_audit_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events are append-only';
END;
$$;
DROP TRIGGER IF EXISTS audit_events_immutable ON audit_events;
CREATE TRIGGER audit_events_immutable BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_event_mutation();

CREATE TABLE IF NOT EXISTS job_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type text NOT NULL CHECK (job_type IN ('process_upload', 'run_detector', 'send_notice', 'preserve_evidence')),
  aggregate_id uuid NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'retry', 'done', 'dead')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_outbox_ready_idx ON job_outbox(available_at, created_at) WHERE state IN ('queued', 'retry');

-- Production role grants are environment-specific. The runtime API role should not own these
-- tables and must receive INSERT/SELECT (but no UPDATE/DELETE) on audit_events.
