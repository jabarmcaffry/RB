CREATE INDEX IF NOT EXISTS public_posts_search_idx
  ON public_posts USING gin(to_tsvector('simple',body))
  WHERE publication_state='published';

CREATE INDEX IF NOT EXISTS public_replies_search_idx
  ON public_replies USING gin(to_tsvector('simple',body))
  WHERE publication_state='published';

CREATE INDEX IF NOT EXISTS public_posts_cursor_idx
  ON public_posts ((coalesce(published_at,created_at)) DESC,id DESC)
  WHERE publication_state='published';
