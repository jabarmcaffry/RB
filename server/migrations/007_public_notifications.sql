CREATE TABLE IF NOT EXISTS public_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  target_kind text NOT NULL CHECK (target_kind IN ('post','reply','profile')),
  target_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('reply','post','like','mention','repost','follow','followRequest')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (recipient_id <> actor_id)
);
CREATE INDEX IF NOT EXISTS public_notifications_recipient_idx ON public_notifications(recipient_id,created_at DESC);
CREATE INDEX IF NOT EXISTS public_notifications_unread_idx ON public_notifications(recipient_id,created_at DESC) WHERE read_at IS NULL;
