ALTER TABLE public_posts ADD COLUMN search_only boolean NOT NULL DEFAULT false;
ALTER TABLE public_posts ADD COLUMN public_interest_reason text;
ALTER TABLE public_posts ADD COLUMN public_interest_approved_by text REFERENCES admin_principals(subject);
ALTER TABLE public_posts ADD COLUMN public_interest_approved_at timestamptz;
ALTER TABLE public_posts ADD CONSTRAINT public_interest_review_required CHECK (
  NOT search_only OR (public_interest_approved_by IS NOT NULL AND public_interest_approved_at IS NOT NULL
    AND length(public_interest_reason) BETWEEN 10 AND 2000)
);

-- An edit never inherits the exception granted to an older version.
CREATE FUNCTION hold_edited_public_interest_post() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.search_only AND (NEW.body IS DISTINCT FROM OLD.body OR NEW.content_blocks IS DISTINCT FROM OLD.content_blocks) THEN
    NEW.publication_state := 'held';
    NEW.published_at := NULL;
  END IF;
  IF NEW.search_only AND NEW.publication_state='published' AND NEW.edited_at IS NOT NULL
     AND NEW.public_interest_approved_at < NEW.edited_at THEN
    RAISE EXCEPTION 'Edited public-interest material requires a new review';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER hold_edited_public_interest_post BEFORE UPDATE ON public_posts
FOR EACH ROW EXECUTE FUNCTION hold_edited_public_interest_post();

ALTER TABLE support_tickets DROP CONSTRAINT support_tickets_category_check;
ALTER TABLE support_tickets ADD CONSTRAINT support_tickets_category_check CHECK(category IN ('help','account','privacy','legal','safety','intimate_image','other'));
ALTER TABLE support_tickets ADD COLUMN removal_notice jsonb;
ALTER TABLE support_tickets ADD COLUMN response_due_at timestamptz;
CREATE INDEX support_tickets_removal_deadline_idx ON support_tickets(response_due_at) WHERE category='intimate_image' AND status<>'closed';

CREATE TABLE prohibited_media_hashes (
  sha256 bytea PRIMARY KEY CHECK(octet_length(sha256)=32),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION prevent_removed_media_publication() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state='published' AND EXISTS(SELECT 1 FROM prohibited_media_hashes h WHERE h.sha256=NEW.sha256) THEN
    RAISE EXCEPTION 'This file was removed following a validated intimate-image request';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prevent_removed_media_publication BEFORE INSERT OR UPDATE ON media_assets
FOR EACH ROW EXECUTE FUNCTION prevent_removed_media_publication();
