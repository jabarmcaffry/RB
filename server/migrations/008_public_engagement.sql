CREATE TABLE IF NOT EXISTS public_post_engagement (
  post_id uuid NOT NULL REFERENCES public_posts(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('impression','click','read','share')),
  context text NOT NULL CHECK (char_length(context) BETWEEN 1 AND 500),
  position integer CHECK (position IS NULL OR position >= 0),
  event_day date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(post_id,account_id,kind,context,event_day)
);
CREATE INDEX IF NOT EXISTS public_post_engagement_analytics_idx ON public_post_engagement(post_id,event_day,kind,context);
