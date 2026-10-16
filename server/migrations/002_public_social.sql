CREATE TABLE IF NOT EXISTS public_profiles (
  account_id uuid PRIMARY KEY REFERENCES user_accounts(id) ON DELETE CASCADE,
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 240),
  private_account boolean NOT NULL DEFAULT false,
  allow_crawling boolean NOT NULL DEFAULT false,
  allow_replies text NOT NULL DEFAULT 'everyone' CHECK (allow_replies IN ('everyone','following','mentioned')),
  allow_mentions text NOT NULL DEFAULT 'everyone' CHECK (allow_mentions IN ('everyone','following','none')),
  post_audience text NOT NULL DEFAULT 'everyone' CHECK (post_audience IN ('everyone','followers')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public_follows (
  requester_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (requester_id,recipient_id), CHECK (requester_id<>recipient_id)
);
CREATE INDEX IF NOT EXISTS public_follows_recipient_idx ON public_follows(recipient_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public_follow_requests (
  requester_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (requester_id,recipient_id), CHECK (requester_id<>recipient_id)
);
CREATE INDEX IF NOT EXISTS public_follow_requests_recipient_idx ON public_follow_requests(recipient_id,created_at);
CREATE TABLE IF NOT EXISTS public_blocks (
  blocker_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id,blocked_id), CHECK (blocker_id<>blocked_id)
);
INSERT INTO public_profiles(account_id) SELECT id FROM user_accounts ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION create_public_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO public_profiles(account_id) VALUES (NEW.id) ON CONFLICT DO NOTHING; RETURN NEW; END;
$$;
DROP TRIGGER IF EXISTS public_profile_from_account ON user_accounts;
CREATE TRIGGER public_profile_from_account AFTER INSERT ON user_accounts FOR EACH ROW EXECUTE FUNCTION create_public_profile();
