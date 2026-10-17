ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS approved_key text UNIQUE;
ALTER TABLE public_posts DROP CONSTRAINT IF EXISTS public_posts_body_check;
ALTER TABLE public_posts ADD CONSTRAINT public_posts_body_length_check CHECK (length(body) <= 2000);

CREATE TABLE IF NOT EXISTS public_post_media (
  post_id uuid NOT NULL REFERENCES public_posts(id) ON DELETE CASCADE,
  media_id uuid NOT NULL UNIQUE REFERENCES media_assets(id),
  position integer NOT NULL CHECK (position >= 0),
  display_name text NOT NULL,
  PRIMARY KEY (post_id, media_id)
);

CREATE INDEX IF NOT EXISTS public_post_media_post_idx ON public_post_media(post_id, position);
