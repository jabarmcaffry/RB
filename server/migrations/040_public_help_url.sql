ALTER TABLE public_push_vapid_keys ALTER COLUMN subject SET DEFAULT 'https://www.rebur.co/help';
UPDATE public_push_vapid_keys
SET subject='https://www.rebur.co/help'
WHERE subject IN ('https://www.rebur.co/settings/support','https://www.rebur.co/support');
