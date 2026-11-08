ALTER TABLE user_accounts ADD COLUMN beta_referral_token text;
CREATE UNIQUE INDEX user_accounts_beta_referral_token_idx ON user_accounts(beta_referral_token) WHERE beta_referral_token IS NOT NULL;

CREATE TABLE beta_waitlist_sessions (
  token_hash bytea PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX beta_waitlist_sessions_expiry_idx ON beta_waitlist_sessions(expires_at);

CREATE TABLE beta_signup_signals (
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  device_hash bytea NOT NULL,
  network_hash bytea,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id,device_hash)
);
CREATE INDEX beta_signup_signals_network_idx ON beta_signup_signals(network_hash,last_seen_at);
CREATE INDEX beta_signup_signals_expiry_idx ON beta_signup_signals(last_seen_at);

CREATE TABLE beta_referrals (
  referred_account_id uuid PRIMARY KEY REFERENCES user_accounts(id) ON DELETE CASCADE,
  referrer_account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending_verification' CHECK(status IN ('pending_verification','qualified','review','rejected')),
  risk_reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by text,
  CHECK(referred_account_id<>referrer_account_id)
);
CREATE INDEX beta_referrals_priority_idx ON beta_referrals(referrer_account_id,status,verified_at);

CREATE TABLE beta_access_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash bytea NOT NULL UNIQUE,
  label text NOT NULL CHECK(char_length(label) BETWEEN 1 AND 80),
  max_uses integer NOT NULL CHECK(max_uses BETWEEN 1 AND 10000),
  used_count integer NOT NULL DEFAULT 0 CHECK(used_count>=0 AND used_count<=max_uses),
  disabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE beta_code_redemptions (
  code_id uuid NOT NULL REFERENCES beta_access_codes(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(code_id,account_id)
);
