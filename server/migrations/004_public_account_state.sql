CREATE TABLE IF NOT EXISTS public_account_state (
  account_id uuid PRIMARY KEY REFERENCES user_accounts(id) ON DELETE CASCADE,
  state jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(state)='object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
