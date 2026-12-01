-- Standard media moderation uses the approved upload processor and OpenAI only.
-- Restricted child-safety workflows keep their separate provider records.
DELETE FROM detector_runs d
USING moderation_cases c
WHERE d.case_id=c.id
  AND d.provider='google_content_safety'
  AND c.restricted=false;
