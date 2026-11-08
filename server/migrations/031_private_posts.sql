ALTER TABLE public_posts
  DROP CONSTRAINT public_posts_audience_check,
  ADD CONSTRAINT public_posts_audience_check CHECK (audience IN ('everyone', 'followers', 'private'));

ALTER TABLE public_profiles
  DROP CONSTRAINT public_profiles_post_audience_check,
  ADD CONSTRAINT public_profiles_post_audience_check CHECK (post_audience IN ('everyone', 'followers', 'private'));
