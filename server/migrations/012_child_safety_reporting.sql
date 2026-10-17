ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS sha256_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS received_at timestamptz;

ALTER TABLE restricted_case_metadata
  ADD COLUMN IF NOT EXISTS reporting_status text NOT NULL DEFAULT 'needs_assessment'
    CHECK (reporting_status IN ('needs_assessment','assessing','report_required','submitted','not_reportable')),
  ADD COLUMN IF NOT EXISTS reporting_decision_reason text,
  ADD COLUMN IF NOT EXISTS reporting_decided_by text,
  ADD COLUMN IF NOT EXISTS reporting_decided_at timestamptz,
  ADD COLUMN IF NOT EXISTS ncmec_report_id text,
  ADD COLUMN IF NOT EXISTS report_submission_method text
    CHECK (report_submission_method IS NULL OR report_submission_method IN ('api','web_form')),
  ADD COLUMN IF NOT EXISTS report_submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS preservation_reference text,
  ADD COLUMN IF NOT EXISTS preservation_manifest jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS preservation_verified_at timestamptz;

CREATE INDEX IF NOT EXISTS restricted_case_reporting_idx
  ON restricted_case_metadata(reporting_status, report_submitted_at)
  WHERE reporting_status IN ('needs_assessment','assessing','report_required','submitted');

CREATE UNIQUE INDEX IF NOT EXISTS restricted_openai_media_signal_unique_idx
  ON moderation_cases(media_id, source, reason_code)
  WHERE restricted = true AND source = 'openai_signal';
