ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_state_check;
ALTER TABLE media_assets ADD CONSTRAINT media_assets_state_check
  CHECK (state IN ('requested', 'uploaded', 'processing', 'processed', 'held', 'published', 'rejected', 'failed', 'deleting'));
