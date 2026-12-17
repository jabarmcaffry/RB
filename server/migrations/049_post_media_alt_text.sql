ALTER TABLE public_post_media
  ADD COLUMN IF NOT EXISTS alt_text text;
