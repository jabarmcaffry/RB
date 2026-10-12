# Creator analytics and boost previews

## Analytics

Authors can open `/analytics/<post-id>` from Analytics beside their own post's views or its options menu. Other authors and guests see an unavailable page with no analytics. This is a UI ownership guard in the local prototype; a future API must enforce authenticated ownership independently.

Available metrics: public view count, result impressions, tracked opens, unique tracked readers, click-through rate, qualified reads, likes/dislikes, replies, participants, saves, reposts, and tracked shares. Traffic has 7-day, 30-day and all-retained filters. Views and current votes/replies/saves/reposts are lifetime/current counters, not historical snapshots.

Click/read events are paired to an impression with the same viewer, context and UTC day; duplicates and orphan feedback do not inflate results. Creator traffic is excluded from recorded traffic, while the public view counter remains unchanged. Direct opens are not result impressions and are excluded from CTR. No impressions means unavailable CTR, not a fabricated zero percent. Search query aggregates, traffic-source breakdowns and a seven-day tracked daily visitor chart are included. Data retention remains the existing bounded event log, so historical data can be incomplete.

Qualified reads are a proxy, not measured reading completion or average dwell time. Shared links include successful copy/share actions, not confirmed recipient views. No demographic, purchase conversion, revenue, or delivered-share metrics are fabricated.

## Boost flow

Authors choose placement (For You, Search, or both), optional Search topic words, one of three illustrative budget/duration plans ($5/1 day, $15/3 days, $35/7 days), review the selection, and start a local preview. These prices are placeholders, not a published paid service. No card details, payment SDK, checkout request, charges, refunds, or revenue collection are implemented.

Saved previews appear in the author's analytics with $0 charged, preview impressions/clicks, pause/resume and expiration. Starting or resuming another preview for the same post pauses the earlier one. Previews persist in local browser data and end according to their start timestamp plus duration. Deleted posts/profiles lose their preview records.

Reader-facing placements are visibly marked **Sponsored · Local preview**. At most two preview placements are inserted after three and eleven available entries. The promoted post appears once in the list. Remaining organic results retain their relative order; purchase budget is never added to the organic relevance score. A search preview must already be eligible in the organic query candidate set, and must match configured topic words if provided. Blocked authors, personally disliked promoted posts and expired/paused previews are not eligible.

Impressions, clicks and qualified reading from a preview use `boost:<campaign-id>:<surface-context>`, keeping preview traffic out of the organic query/feed CTR signal. Current rendered placement positions are retained for both ordinary and sponsored cards. Analytics separates preview traffic from Search, For You and Direct sources. The preview is local to the browser, and neither guarantees reach nor buys delivery.

## Payment integration later

Live boosting will require authenticated campaign ownership, server-side plan validation, approved content and placement eligibility, a server-created checkout session, verified payment webhooks and activation only after confirmed payment/approval. The server will also need delivery pacing, impression accounting, frequency limits, real budget/spend tracking, expiry and cancellation/refund handling, reliable campaign attribution and clear sponsored labels. These are future integration requirements, not functions currently executed by the local preview.
