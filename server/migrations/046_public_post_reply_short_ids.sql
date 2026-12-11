ALTER TABLE public_posts ADD COLUMN IF NOT EXISTS short_id text;
ALTER TABLE public_replies ADD COLUMN IF NOT EXISTS short_id text;

-- UUID v4 supplies cryptographically secure random bytes. Rejection sampling
-- below 248 avoids modulo bias when mapping a full random byte to Base62.
CREATE OR REPLACE FUNCTION rebur_random_public_id() RETURNS text
LANGUAGE plpgsql VOLATILE AS $function$
DECLARE
  alphabet text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  result text := '';
  random_value integer;
BEGIN
  WHILE length(result) < 10 LOOP
    random_value := get_byte(uuid_send(gen_random_uuid()), 0);
    IF random_value < 248 THEN
      result := result || substr(alphabet, (random_value % 62) + 1, 1);
    END IF;
  END LOOP;
  RETURN result;
END
$function$;

-- Existing IDs remain internal UUIDs. Backfill separate, opaque public IDs without
-- depending on an optional PostgreSQL extension.
DO $migration$
DECLARE
  item_id uuid;
  candidate text;
BEGIN
  FOR item_id IN SELECT id FROM public_posts WHERE short_id IS NULL ORDER BY id LOOP
    LOOP
      candidate := rebur_random_public_id();
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public_posts WHERE short_id = candidate);
    END LOOP;
    UPDATE public_posts SET short_id = candidate WHERE id = item_id;
  END LOOP;

  FOR item_id IN SELECT id FROM public_replies WHERE short_id IS NULL ORDER BY post_id, id LOOP
    LOOP
      candidate := rebur_random_public_id();
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public_replies WHERE post_id = (SELECT post_id FROM public_replies WHERE id = item_id) AND short_id = candidate
      );
    END LOOP;
    UPDATE public_replies SET short_id = candidate WHERE id = item_id;
  END LOOP;
END
$migration$;

-- Defaults protect briefly overlapping older app instances during a rolling deploy.
ALTER TABLE public_posts ALTER COLUMN short_id SET DEFAULT rebur_random_public_id();
ALTER TABLE public_replies ALTER COLUMN short_id SET DEFAULT rebur_random_public_id();
ALTER TABLE public_posts ALTER COLUMN short_id SET NOT NULL;
ALTER TABLE public_replies ALTER COLUMN short_id SET NOT NULL;

ALTER TABLE public_posts ADD CONSTRAINT public_posts_short_id_format_check CHECK (short_id ~ '^[0-9A-Za-z]{10}$');
ALTER TABLE public_posts ADD CONSTRAINT public_posts_short_id_key UNIQUE (short_id);
ALTER TABLE public_replies ADD CONSTRAINT public_replies_short_id_format_check CHECK (short_id ~ '^[0-9A-Za-z]{10}$');
ALTER TABLE public_replies ADD CONSTRAINT public_replies_post_short_id_key UNIQUE (post_id, short_id);
