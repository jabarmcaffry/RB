ALTER TABLE public_profiles
  DROP CONSTRAINT IF EXISTS public_profiles_bio_check,
  ADD CONSTRAINT public_profiles_bio_check CHECK (char_length(bio) <= 256);

ALTER TABLE public_posts
  DROP CONSTRAINT IF EXISTS public_posts_body_length_check,
  DROP CONSTRAINT public_posts_body_or_media_check,
  ADD CONSTRAINT public_posts_body_or_media_check CHECK (
    char_length(body) <= 2048 AND (
      char_length(body) > 0 OR quoted_post_id IS NOT NULL OR quoted_reply_id IS NOT NULL
      OR content_blocks @> '[{"type":"media"}]'::jsonb
    )
  );
