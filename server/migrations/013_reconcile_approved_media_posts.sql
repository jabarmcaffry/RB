WITH repaired AS (
  UPDATE public_posts p
  SET publication_state = 'published',
      published_at = COALESCE(p.published_at, now())
  WHERE p.publication_state = 'held'
    AND EXISTS (
      SELECT 1
      FROM moderation_cases text_case
      WHERE text_case.target_kind = 'post'
        AND text_case.target_id = p.id
        AND text_case.status = 'resolved'
        AND text_case.outcome = 'approved'
    )
    AND EXISTS (SELECT 1 FROM public_post_media pm WHERE pm.post_id = p.id)
    AND NOT EXISTS (
      SELECT 1
      FROM public_post_media pm
      JOIN media_assets m ON m.id = pm.media_id
      WHERE pm.post_id = p.id
        AND (m.state <> 'published' OR m.approved_key IS NULL)
    )
  RETURNING p.id
)
INSERT INTO audit_events (
  event_type, entity_type, entity_id, request_id, reason, new_value
)
SELECT
  'approved_media_post_publication_reconciled',
  'public_post',
  repaired.id::text,
  gen_random_uuid(),
  'Post publication synchronized with its approved media and completed text review',
  jsonb_build_object('publicationState', 'published')
FROM repaired;
