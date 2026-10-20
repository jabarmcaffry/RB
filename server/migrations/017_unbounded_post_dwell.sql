ALTER TABLE public_post_engagement
  DROP CONSTRAINT IF EXISTS public_post_engagement_duration_ms_check;

ALTER TABLE public_post_engagement
  ALTER COLUMN duration_ms TYPE bigint USING duration_ms::bigint;

ALTER TABLE public_post_engagement
  ADD CONSTRAINT public_post_engagement_duration_ms_check
  CHECK (duration_ms >= 0);
