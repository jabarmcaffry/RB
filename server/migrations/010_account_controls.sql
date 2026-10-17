ALTER TABLE public_sessions ADD COLUMN IF NOT EXISTS user_agent text NOT NULL DEFAULT '';

ALTER TABLE public_profiles ADD COLUMN IF NOT EXISTS allow_messages text NOT NULL DEFAULT 'everyone'
  CHECK (allow_messages IN ('everyone','following','none'));
ALTER TABLE public_profiles ADD COLUMN IF NOT EXISTS show_activity_status boolean NOT NULL DEFAULT false;
ALTER TABLE public_profiles ADD COLUMN IF NOT EXISTS show_profile_in_recommendations boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public_direct_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  publication_state text NOT NULL DEFAULT 'published' CHECK (publication_state IN ('published','held')),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CHECK (sender_id <> recipient_id)
);
CREATE INDEX IF NOT EXISTS public_direct_messages_inbox_idx
  ON public_direct_messages(recipient_id, created_at DESC) WHERE publication_state='published';
CREATE INDEX IF NOT EXISTS public_direct_messages_thread_idx
  ON public_direct_messages(sender_id, recipient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth_secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(account_id, endpoint)
);
CREATE INDEX IF NOT EXISTS public_push_subscriptions_account_idx
  ON public_push_subscriptions(account_id);

CREATE TABLE IF NOT EXISTS public_push_vapid_keys (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  public_key text NOT NULL,
  private_key text NOT NULL,
  subject text NOT NULL DEFAULT 'mailto:support@rebur.co',
  created_at timestamptz NOT NULL DEFAULT now()
);
