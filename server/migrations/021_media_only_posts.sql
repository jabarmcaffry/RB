ALTER TABLE public_posts
  DROP CONSTRAINT IF EXISTS public_posts_body_check;

ALTER TABLE public_posts
  ADD CONSTRAINT public_posts_body_or_media_check
  CHECK (
    length(body) <= 2000
    AND (length(body) > 0 OR quoted_post_id IS NOT NULL OR content_blocks @> '[{"type":"media"}]'::jsonb)
  );
