CREATE TABLE public_post_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  post_id uuid NOT NULL REFERENCES public_posts(id) ON DELETE CASCADE,
  editor_account_id uuid REFERENCES user_accounts(id) ON DELETE SET NULL,
  body text NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX public_post_versions_history_idx ON public_post_versions(post_id, saved_at DESC, id DESC);

CREATE TABLE public_reply_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reply_id uuid NOT NULL REFERENCES public_replies(id) ON DELETE CASCADE,
  editor_account_id uuid REFERENCES user_accounts(id) ON DELETE SET NULL,
  body text NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX public_reply_versions_history_idx ON public_reply_versions(reply_id, saved_at DESC, id DESC);
