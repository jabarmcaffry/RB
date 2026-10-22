ALTER TABLE public_posts
  ADD COLUMN IF NOT EXISTS content_blocks jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public_posts
  DROP CONSTRAINT IF EXISTS public_posts_content_blocks_array_check;

ALTER TABLE public_posts
  ADD CONSTRAINT public_posts_content_blocks_array_check
  CHECK (jsonb_typeof(content_blocks) = 'array');
