-- Re-encode old public image derivatives before future exports/serving. The worker
-- swaps the approved key only after a successful, validated metadata-stripping pass.
WITH legacy AS (
  UPDATE media_assets m SET state='processing',updated_at=now()
  WHERE m.state='published'
    AND m.content_type LIKE 'image/%'
    AND m.approved_key IS NOT NULL
    AND m.processing_version IS DISTINCT FROM 'image-metadata-stripped-v1'
    AND NOT EXISTS (
      SELECT 1 FROM moderation_cases c
      WHERE c.restricted AND (
        c.media_id=m.id OR c.target_id=m.id OR
        (c.target_kind='post' AND c.target_id IN (SELECT pm.post_id FROM public_post_media pm WHERE pm.media_id=m.id))
      )
    )
  RETURNING m.id,m.approved_key
)
INSERT INTO job_outbox(job_type,aggregate_id,idempotency_key,payload)
SELECT 'process_upload',legacy.id,'strip-published-image-metadata-v1:'||legacy.id::text,
       jsonb_build_object('stripPublishedImageMetadata',true,'sourceKey',legacy.approved_key)
FROM legacy
ON CONFLICT (idempotency_key) DO NOTHING;
