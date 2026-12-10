-- Direct messaging has no active API or client surface. Remove the dormant schema
-- rather than implying that a private-message feature is available.
DROP TABLE IF EXISTS public_direct_messages;
ALTER TABLE public_profiles DROP COLUMN IF EXISTS allow_messages;
