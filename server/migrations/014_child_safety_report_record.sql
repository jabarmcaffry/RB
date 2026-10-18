ALTER TABLE restricted_case_metadata
  ADD COLUMN IF NOT EXISTS report_submission_record text;
