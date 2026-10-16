CREATE TABLE IF NOT EXISTS public_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public_posts(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public_replies(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 3000),
  publication_state text NOT NULL DEFAULT 'held' CHECK (publication_state IN ('held','published','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  CHECK (parent_id IS NULL OR parent_id<>id)
);
CREATE INDEX IF NOT EXISTS public_replies_post_feed_idx ON public_replies(post_id,created_at) WHERE publication_state='published';
CREATE TABLE IF NOT EXISTS public_post_likes (
  post_id uuid NOT NULL REFERENCES public_posts(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(post_id,account_id)
);
CREATE TABLE IF NOT EXISTS public_reply_likes (
  reply_id uuid NOT NULL REFERENCES public_replies(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(reply_id,account_id)
);
