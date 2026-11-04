-- Older challenges have no reliable audience and must be restarted.
ALTER TABLE login_email_challenges
  ADD COLUMN IF NOT EXISTS audience text CHECK (audience IN ('public', 'admin'));
