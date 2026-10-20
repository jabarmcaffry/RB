# Creator analytics and boost previews

## Analytics

Authors can open `/analytics/<post-id>` from Analytics beside their own post's views or its options menu. The analytics API enforces authenticated ownership and reads server-side activity from Neon.

Available metrics: public view count, result impressions, clicks, people who clicked, click-through rate, average active time on the full post page, likes/dislikes, replies, participants, saves, reposts, and tracked shares. Traffic has 7-day, 30-day and all-retained filters. Views and current votes/replies/saves/reposts are lifetime/current counters, not historical snapshots.

Clicks are paired to impressions from the same viewer, context and UTC day; duplicates and orphan activity do not inflate results. Creator traffic is excluded from recorded traffic, while the public view counter remains unchanged. Direct clicks are not result impressions and are excluded from CTR. No impressions means unavailable CTR, not a fabricated zero percent. Search query aggregates, traffic-source breakdowns and a seven-day tracked daily visitor chart are included. Data retention remains the existing bounded event log, so historical data can be incomplete.

Active post time starts only on the full post page and pauses while the document is hidden or unfocused. On text posts, counting pauses after 60 seconds without input, pointer, touch, or scroll activity. A playing video keeps counting without interaction through its first playback; after it ends or loops, counting continues for 30 seconds, then stops until the viewer interacts. There is no fixed session-duration cap or outlier clipping. Analytics reports each viewer's longest visit per UTC day and uses the unadjusted average of those viewer-days. Feed previews are excluded. This measures active page time, not attention or comprehension.

Clicks are paired to a matching impression for traffic and click-through reporting. Shared links include successful copy/share actions, not confirmed recipient views. No demographic, purchase conversion, revenue, or delivered-share metrics are fabricated.

## Boost flow

Paid boosting is unavailable in production until billing and campaign delivery are configured. Development-only previews use illustrative prices ($5/1 day, $15/3 days, $35/7 days); they do not create a paid campaign. No card details, payment SDK, checkout request, charges, refunds, or revenue collection are implemented.

Saved development previews appear in the author's analytics with $0 charged, preview impressions/clicks, pause/resume and expiration. Starting or resuming another preview for the same post pauses the earlier one. Previews persist in development browser state and end according to their start timestamp plus duration. Deleted posts/profiles lose their preview records. Production uses Neon-backed organic analytics and does not display or deliver these previews.

Reader-facing placements are visibly marked **Sponsored · Local preview**. At most two preview placements are inserted after three and eleven available entries. The promoted post appears once in the list. Remaining organic results retain their relative order; purchase budget is never added to the organic relevance score. A search preview must already be eligible in the organic query candidate set, and must match configured topic words if provided. Blocked authors, personally disliked promoted posts and expired/paused previews are not eligible.

Impressions and clicks from a preview use `boost:<campaign-id>:<surface-context>`, keeping preview traffic out of the organic query/feed CTR signal. Current rendered placement positions are retained for both ordinary and sponsored cards. Analytics separates preview traffic from Search, For You and Direct sources. The preview is local to the browser, and neither guarantees reach nor buys delivery.

## Payment integration later

Live boosting will require authenticated campaign ownership, server-side plan validation, approved content and placement eligibility, a server-created checkout session, verified payment webhooks and activation only after confirmed payment/approval. The server will also need delivery pacing, impression accounting, frequency limits, real budget/spend tracking, expiry and cancellation/refund handling, reliable campaign attribution and clear sponsored labels. These are future integration requirements, not functions currently executed by the local preview.
