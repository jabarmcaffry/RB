ALTER TABLE public_post_engagement
  ADD COLUMN IF NOT EXISTS duration_ms integer NOT NULL DEFAULT 0;

ALTER TABLE public_post_engagement
  DROP CONSTRAINT IF EXISTS public_post_engagement_kind_check;

ALTER TABLE public_post_engagement
  ADD CONSTRAINT public_post_engagement_kind_check
  CHECK (kind IN ('impression','click','read','share','dwell'));

ALTER TABLE public_post_engagement
  DROP CONSTRAINT IF EXISTS public_post_engagement_duration_ms_check;

ALTER TABLE public_post_engagement
  ADD CONSTRAINT public_post_engagement_duration_ms_check
  CHECK (duration_ms BETWEEN 0 AND 1800000);

CREATE INDEX IF NOT EXISTS public_post_engagement_dwell_idx
  ON public_post_engagement(post_id,event_day,duration_ms)
  WHERE kind='dwell';
