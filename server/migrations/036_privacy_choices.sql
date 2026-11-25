ALTER TABLE user_accounts ADD COLUMN privacy_choices jsonb NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(privacy_choices)='object');
