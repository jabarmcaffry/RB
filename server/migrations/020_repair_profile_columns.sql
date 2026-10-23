-- Older installations may already have these tables, causing the original
-- CREATE TABLE IF NOT EXISTS migrations to skip columns required by the API.
ALTER TABLE user_accounts
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public_profiles
  ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS private_account boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_crawling boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_replies text NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS allow_mentions text NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS post_audience text NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public_profiles
  DROP CONSTRAINT IF EXISTS public_profiles_allow_replies_check,
  DROP CONSTRAINT IF EXISTS public_profiles_allow_mentions_check,
  DROP CONSTRAINT IF EXISTS public_profiles_post_audience_check;

ALTER TABLE public_profiles
  ADD CONSTRAINT public_profiles_allow_replies_check
    CHECK (allow_replies IN ('everyone', 'following', 'mentioned')),
  ADD CONSTRAINT public_profiles_allow_mentions_check
    CHECK (allow_mentions IN ('everyone', 'following', 'none')),
  ADD CONSTRAINT public_profiles_post_audience_check
    CHECK (post_audience IN ('everyone', 'followers'));
