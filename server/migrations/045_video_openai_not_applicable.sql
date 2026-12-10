ALTER TABLE detector_runs DROP CONSTRAINT IF EXISTS detector_runs_state_check;
ALTER TABLE detector_runs
  ADD CONSTRAINT detector_runs_state_check
  CHECK (state IN ('pending', 'passed', 'flagged', 'failed', 'not_applicable'));

UPDATE detector_runs d
SET state = 'not_applicable',
    required = false,
    result_code = 'video_not_supported',
    safe_summary = 'OpenAI moderation does not process video; video is handled by HLS validation and whole-post human review',
    completed_at = COALESCE(d.completed_at, now())
FROM moderation_cases c
JOIN media_assets m ON m.id = c.media_id
WHERE d.case_id = c.id
  AND d.provider = 'openai'
  AND m.content_type LIKE 'video/%'
  AND d.state IN ('pending', 'failed');
