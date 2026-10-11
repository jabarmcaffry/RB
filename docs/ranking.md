# Rebur search and For You, version 1

This is internal post discovery, not website SEO, a Google replica, or a factual credibility score. Google describes relevance, query-dependent freshness, and aggregated interaction signals publicly, but does not supply a formula we can copy:
- https://www.google.com/search/howsearchworks/how-search-works/ranking-results/
- https://developers.google.com/search/docs/appearance/ranking-systems-guide

## Search

Candidates must match a meaningful query word in the post body. Query coverage sorts first; among equal coverage, BM25 gives distinctive words more weight, saturates repetition, and normalizes document length. Exact multiword phrases get a 30% relevance boost. Existing search snippets and full posts stay unchanged.

Multiply that relevance score by these bounded adjustments:

| Signal | Maximum adjustment |
| --- | --- |
| Query coverage in opening 40 words | +6% |
| Freshness, seven-day half-life | +4% |
| Smoothed balance of likes/dislikes | −5% to +5% |
| Unique savers, sharers and reposters | +5% |
| Unique other participants replying within seven days | +4% |
| Query-specific click and reading feedback | −4% to +4% |

The total multiplier is bounded to 0.91–1.28. These are initial tunable weights, not experimentally proven optimal values. Forty opening words approximate a short preview; using actual rendered lines would make ranking depend on screen size. A mention near the end can still win through better relevance or stronger engagement. Following and follower counts do not affect search.

## Measurements

A result impression requires at least half the card to remain in the viewport for one continuous second while the document is visible. Clicking before that threshold also establishes an impression. Clicks retain search-query or feed context and result position. Votes, replies, saves and reposts are existing explicit actions; shares count only after native sharing succeeds or the link is copied. Cancelled sharing does not count.

A reading signal requires 15 seconds on the opened post with the document visible; hidden-tab time and timer stalls do not count. A quick close contributes a click but no reading signal. Reading is a proxy for interest, not proof of reading, agreement or accuracy. Direct visits can inform personal interests, but do not affect search/feed CTR.

Each event is deduplicated by viewer, post, context, kind and UTC day. Signed-in local profiles and persistent guest browser IDs are distinct viewers. Clicks require an impression; reading requires a click. Query-specific feedback uses the latest 30 days. CTR is smoothed with ten prior impressions and compared to observed CTR within four coarse position buckets (ranks 1–3, 4–6, 7–9, 10+), reducing low-sample and position bias. This approximation still needs real traffic experiments. Reading feedback is smoothed with five prior clicks. No raw click totals receive a ranking boost.

Store at most 5,000 engagement events from the last 90 days. Existing daily view counts are separate and unchanged. Deleting a post removes its votes and telemetry. Legacy likes survive; selecting dislike removes your like and vice versa. Selecting the same vote again clears it.

## For You

The Following tab is merged into For You; old Following links and default preferences resolve to For You. Search stays the initial guest entry point.

Start from unblocked posts, including independent reposts. Infer interests from shared body vocabulary in liked, saved, reposted, successfully shared and meaningfully read posts. Dislikes reduce related interest and lower the disliked post. Reading/share interest decays with a 30-day half-life. Quoted original text can inform repost interests unless its author is blocked.

Score: 0.30 freshness + 0.35 interest affinity + 0.25 followed author + 0.05 mutual follow + 0.10 endorsement by a followed person + bounded engagement (0.15 votes + 0.15 commitments + 0.10 discussion + 0.10 feed-specific interaction). A personally disliked post loses another 0.70. Follower totals are never a popularity score. An endorsement is a followed person's like, save or repost, not every action by every follower.

Every fifth slot reserves a discovery opportunity outside followed authors and established interests when available. Avoid three consecutive posts from one author when alternatives remain. New users get freshness/engagement plus author diversity; zero-history posts are eligible. Telemetry updates do not move the list currently being read. New navigation and explicit votes, saves, follows, replies or catalog changes can rerank it.

## Current limits and next evaluation

All accounts, votes and analytics remain browser-local. This does not yet aggregate real users or synchronize across devices. A future backend must validate events, enforce identity/rate limits and deduplicate centrally before treating these as trustworthy public signals. No new database or media service is connected by this change.

Evaluate relevance judgments, query success, position-adjusted CTR, useful reading, saves, author diversity and discovery coverage together. Popular engagement is not factual reliability; do not optimize solely for clicks, time spent, or agreement. Tune coefficients using real examples and controlled experiments rather than treating this first formula as final.
