ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS video_processed_at timestamptz;

COMMENT ON COLUMN media_assets.video_processed_at IS
  'Timestamp when FFmpeg generated and validated the H.264/AAC HLS rendition set.';
