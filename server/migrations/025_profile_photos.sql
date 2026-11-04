ALTER TABLE media_assets ADD COLUMN purpose text NOT NULL DEFAULT 'post'
  CHECK (purpose IN ('post', 'profile_photo'));

ALTER TABLE public_profiles
  ADD COLUMN avatar_media_id uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  ADD COLUMN avatar_previous_id uuid REFERENCES media_assets(id) ON DELETE SET NULL;

CREATE INDEX public_profiles_avatar_media_idx ON public_profiles(avatar_media_id) WHERE avatar_media_id IS NOT NULL;
CREATE INDEX public_profiles_avatar_previous_idx ON public_profiles(avatar_previous_id) WHERE avatar_previous_id IS NOT NULL;
CREATE INDEX public_posts_author_page_idx ON public_posts(account_id,(coalesce(published_at,created_at)) DESC,id DESC)
  WHERE publication_state='published';

CREATE VIEW public_profile_photos AS
SELECT p.account_id,
  CASE
    WHEN current_photo.state = 'published' AND current_photo.approved_key IS NOT NULL THEN current_photo.id
    WHEN previous_photo.state = 'published' AND previous_photo.approved_key IS NOT NULL THEN previous_photo.id
  END AS avatar_id,
  CASE
    WHEN current_photo.state IN ('uploaded', 'processing', 'processed', 'held') THEN 'pending'
    WHEN current_photo.state IN ('rejected', 'failed', 'deleting') THEN 'unavailable'
  END AS avatar_review
FROM public_profiles p
LEFT JOIN media_assets current_photo ON current_photo.id = p.avatar_media_id
LEFT JOIN media_assets previous_photo ON previous_photo.id = p.avatar_previous_id;
