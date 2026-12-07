ALTER TABLE public_profiles
  ALTER COLUMN allow_crawling SET DEFAULT true;

UPDATE public_profiles
SET allow_crawling=true,updated_at=now()
WHERE allow_crawling=false;
