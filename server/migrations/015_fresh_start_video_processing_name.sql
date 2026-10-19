UPDATE media_assets
SET processing_version = 'fresh-start-v1'
WHERE processing_version = 'ffmpeg-faststart-mobile-v2';

UPDATE job_outbox
SET idempotency_key = 'repair-fresh-start:' || substring(idempotency_key from length('repair-mobile-video:') + 1)
WHERE idempotency_key LIKE 'repair-mobile-video:%';
