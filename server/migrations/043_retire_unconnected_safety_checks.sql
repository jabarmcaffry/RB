-- Retire the unconnected external checks without converting missing results into passes.
-- Preserve a generic, non-authoritative history record and keep manual restricted review intact.
ALTER TABLE detector_runs DROP CONSTRAINT IF EXISTS detector_runs_provider_check;

UPDATE detector_runs
SET provider='retired_external_check',
    model_version=COALESCE(model_version,provider),
    state='failed',
    required=false,
    result_code='retired_external_check:'||state,
    safe_summary='No current automated result is available; this record does not constitute a pass. Continue manual restricted-case review.',
    completed_at=COALESCE(completed_at,now())
WHERE provider IN ('google_content_safety','csai_match');

ALTER TABLE detector_runs
  ADD CONSTRAINT detector_runs_provider_check
  CHECK (provider IN ('openai','upload_processor','retired_external_check'));
