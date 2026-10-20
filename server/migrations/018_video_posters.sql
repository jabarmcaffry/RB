ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS poster_key text UNIQUE;
