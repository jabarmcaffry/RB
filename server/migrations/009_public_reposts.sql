ALTER TABLE public_posts ADD COLUMN IF NOT EXISTS quoted_post_id uuid REFERENCES public_posts(id) ON DELETE CASCADE;
ALTER TABLE public_posts DROP CONSTRAINT IF EXISTS public_posts_body_check;
ALTER TABLE public_posts ADD CONSTRAINT public_posts_body_check CHECK (
  (quoted_post_id IS NULL AND char_length(body) BETWEEN 1 AND 2000)
  OR (quoted_post_id IS NOT NULL AND char_length(body) <= 2000)
);
CREATE INDEX IF NOT EXISTS public_posts_quote_idx ON public_posts(quoted_post_id,created_at DESC) WHERE quoted_post_id IS NOT NULL;
