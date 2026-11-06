CREATE TABLE IF NOT EXISTS support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES user_accounts(id),
  guest_key_hash bytea,
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 120),
  category text NOT NULL CHECK (category IN ('help','account','privacy','legal','safety','other')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','waiting','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((account_id IS NOT NULL) <> (guest_key_hash IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_tickets_account_idx ON support_tickets(account_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_guest_idx ON support_tickets(guest_key_hash,updated_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_queue_idx ON support_tickets(status,updated_at DESC);
CREATE TABLE IF NOT EXISTS support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('user','admin')),
  admin_subject text REFERENCES admin_principals(subject),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((sender='admin') = (admin_subject IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_messages_ticket_idx ON support_messages(ticket_id,created_at,id);
ALTER TABLE public_push_vapid_keys ALTER COLUMN subject SET DEFAULT 'https://www.rebur.co/settings/support';
UPDATE public_push_vapid_keys SET subject='https://www.rebur.co/settings/support'
WHERE lower(subject) IN ('mailto:support@rebur.co','mailto:legal@rebur.co');
