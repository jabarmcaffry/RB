ALTER TABLE public_posts ADD COLUMN IF NOT EXISTS quoted_reply_id uuid REFERENCES public_replies(id) ON DELETE CASCADE;
ALTER TABLE public_posts ADD CONSTRAINT public_posts_single_quote_check CHECK (quoted_post_id IS NULL OR quoted_reply_id IS NULL);
ALTER TABLE public_posts DROP CONSTRAINT IF EXISTS public_posts_body_or_media_check;
ALTER TABLE public_posts ADD CONSTRAINT public_posts_body_or_media_check CHECK (
  char_length(body) <= 2000 AND (
    char_length(body) > 0 OR quoted_post_id IS NOT NULL OR quoted_reply_id IS NOT NULL
    OR content_blocks @> '[{"type":"media"}]'::jsonb
  )
);
CREATE INDEX IF NOT EXISTS public_posts_reply_quote_idx ON public_posts(quoted_reply_id,created_at DESC) WHERE quoted_reply_id IS NOT NULL;
