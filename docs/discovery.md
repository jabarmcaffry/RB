# Search, following, and posting improvements

Implemented November 2, 2026.

## Reader experience

- The two main destinations remain **For You** and **Search**. For You now has **Recommended** and **Following** filters.
- Following shows posts from followed authors in chronological order. It does not inject sponsored or unrelated recommended posts. The selected filter is remembered per account; a feed homepage reopens that filter.
- Search finds conversations through post text and reply text. When a reply adds matching words, the result includes that reply's author and highlighted excerpt. **View reply in conversation** opens the reply directly inside its thread.
- Live search retrieves matches from the full authorized corpus rather than searching only the latest 100 downloaded posts. Search and feeds have explicit **Load more** controls, loading states, and retryable errors.
- Opening an older post fetches that post independently of the initial feed page. Loading another page preserves earlier posts and replies.
- Ranking is refreshed on navigation and explicit content/preference changes, rather than shuffling the list as passive reading telemetry arrives.
- Photo/video attachments are enabled in the regular app. Uploads use the existing private storage, processing, and moderation workflow. `/local` keeps media files and social activity in browser storage and rejects service requests.
- Posts and repost comments retain the **2,000-character** allowance in both modes. The composer explicitly identifies the counter as characters. Existing posts and drafts are retained.
- Replies, including nested replies, can be reposted with or without commentary from conversations, reply previews, search, and profiles. The repost credits the reply author and links directly back to the original reply; its likes and discussion remain separate. Reposting can be undone from the source reply.

## Implementation

`GET /api/posts` accepts `q`, `feed=following`, `post=<uuid>`, `limit`, and `cursor`. PostgreSQL retrieves matching eligible posts and published replies; publication state, account status, follow permissions, blocks, and quoted-post eligibility remain enforced. Hidden or held reply text cannot make a conversation match. The client applies its existing relevance refinements to the loaded candidate pages and displays original content rather than replacing a post with concatenated reply text.

Pagination uses relevance rank, publication timestamp with microsecond precision, and post ID. Cursors are scoped to their query/filter. A cursor is an ordering marker, not an authorization token; visibility is checked on every request. Concurrent edits/publications can change search ranking between pages, so pagination is not a frozen snapshot.

Migration `023_search_and_feed_indexes.sql` adds indexes for published post/reply text and chronological pagination. It is registered in the normal migration runner. It was tested with the existing migrations in an isolated PostgreSQL instance; no production migration was run during implementation.

Migration `024_reply_reposts.sql` adds a reply quote reference and index. Public reply reposts require a published reply in a published public conversation, with eligible public authors and no blocks in either direction. Source visibility is checked again when reading; source deletion removes its reposts. Commentary goes through the existing moderation flow. Bare reposts reuse an already published source; no media can bypass its normal moderation this way. Search also indexes the authorized quoted reply text. Both migrations run through the normal startup migration process.

The public payload now supplies aggregate non-author like counts and a viewer-specific followed-endorsement flag to recommendation scoring. It does not return private save histories or reading histories. This fixes those specific live signal gaps; it does not implement a complete server-side collaborative recommender.

Following traffic has a separate analytics source. It is not treated as recommendation-feed click feedback.

Both client and server use `src/content-limits.json`. `src/features.json` currently enables regular media uploads. Main routes use their host's API, allowing normal preview deployments; only `/local` uses browser-only behavior. Run backend services for the main app, or use `/local` without them.

## Verification and limits

Automated checks exercise full-corpus retrieval beyond 100 recent posts, reply matches, held/blocked/suspended/private content exclusion, followed-private-author access, older deep links, scoped cursors, microsecond pagination, page merging, remembered filter preferences, analytics attribution, media enablement, and text limits. The PostgreSQL checks use an isolated in-memory database with the real migrations and query, not live credentials.

Browser checks use sample data to cover Following, reply search and navigation, composer limits, attachment visibility, and pagination. These checks establish behavior, not improved human satisfaction or proven ranking weights. Search uses token matching rather than semantic question answering, and client reranking is applied to retrieved pages rather than one global BM25 score over every result.
