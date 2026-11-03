# Rebur search and For You, version 2

This is internal post discovery, not website SEO, a Google replica, or a factual credibility score. Google describes relevance, query-dependent freshness, and aggregated interaction signals publicly, but does not supply a formula we can copy:
- https://www.google.com/search/howsearchworks/how-search-works/ranking-results/
- https://developers.google.com/search/docs/appearance/ranking-systems-guide

## Search

Candidates can match a query word in post text or published, visible reply text. The server retrieves authorized full-corpus candidates with PostgreSQL full-text search and cursor pagination; the client applies coverage and relevance refinements to loaded pages. Matching replies are shown with author attribution and links into their conversation. Query coverage sorts first; among equal coverage, BM25 gives distinctive words more weight, saturates repetition, and normalizes document length. Exact multiword phrases get a 30% relevance boost. Existing search snippets and full posts stay unchanged.

Multiply that relevance score by these bounded adjustments:

| Signal | Maximum adjustment |
| --- | --- |
| Query coverage in opening 40 words | +6% |
| Freshness, seven-day half-life | +2% normally; +4% for explicitly current queries |
| Smoothed balance of likes/dislikes | −5% to +5% |
| Unique supporters across saves, shares and reposts | +5% |
| Unique other participants replying within seven days | +4% |
| Query-specific click and reading feedback | −4% to +4% |

The total multiplier is bounded to 0.91–1.28. These remain tunable weights, not experimentally proven optimal values. The usual maximum is 1.26; explicit current queries can reach 1.28. See [research and evaluation](ranking-research.md) for evidence, limitations, and test cases. Forty opening words approximate a short preview; using actual rendered lines would make ranking depend on screen size. A mention near the end can still win through better relevance or stronger engagement. Following and follower counts do not affect search.

## Measurements

A result impression requires at least half the card to remain in the viewport for one continuous second while the document is visible. Clicking before that threshold also establishes an impression. Clicks retain search-query or feed context and result position. Votes, replies, saves and reposts are existing explicit actions; shares count only after native sharing succeeds or the link is copied. Cancelled sharing does not count.

A reading signal requires 8–45 seconds based on post and quoted text length: clamp(6 + words / 9, 8, 45) seconds, with a 15-second minimum when either has media. This is a conservative interest threshold rather than a full-reading estimate. Only time with the document visible counts; hidden-tab time and timer stalls do not count. A quick close contributes a click but no reading signal. Reading is a proxy for interest, not proof of reading, agreement or accuracy. Direct visits can inform personal interests, but do not affect search/feed CTR.

Each event is deduplicated by viewer, post, context, kind and UTC day. Signed-in local profiles and persistent guest browser IDs are distinct viewers. Clicks require an impression; reading requires a click. Query-specific feedback uses the latest 30 days. Collective feedback collapses observations to one effective visitor per post/context in that window. Select the most recent read-qualified exposed day; otherwise the most recent clicked day; otherwise the most recent exposed day. Repeat days cannot manufacture additional visitors. Ignore orphan feedback, future events, and identified author visits in collective scores. Apply a 14-day half-life.

Compare qualified-click rates within four coarse position buckets (ranks 1–3, 4–6, 7–9, 10+), using other posts to establish the baseline. A read-qualified click contributes 1; a click without qualifying reading contributes 0.25. Ten prior impressions stabilize low-sample rates. Reading completion is smoothed with five prior clicks. The final interaction signal is 70% qualified-click-rate lift and 30% reading-rate lift, capped to −1…1 before its small ranking coefficient. This is an approximation, not a causally unbiased estimator of satisfaction. Search/feed contexts stay separate; no raw click totals receive a ranking boost.

The commitment signal counts the union of savers, sharers and reposters, excluding the author. One person taking all three actions counts once. Identified authors' votes also do not affect the collective vote score; visible counters and personal actions remain available.

Store at most 5,000 engagement events from the last 90 days. Existing daily view counts are separate and unchanged. Deleting a post removes its votes and telemetry. Legacy likes survive; selecting dislike removes your like and vice versa. Selecting the same vote again clears it.

## For You

For You includes Recommended and Following filters. Following is chronological and restricted to followed authors, and the filter is remembered per account. `/following` is a distinct route. Search stays the initial guest entry point. Following traffic uses a separate analytics context and does not train recommendation-feed CTR.

Start from unblocked posts, including independent reposts. Infer interests from shared body vocabulary in liked, saved, reposted, successfully shared and meaningfully read posts. The ranking also uses aggregated topic activity from accounts with overlapping positive interests to help rank related posts for people with sparse histories. This is an internal ranking signal; the interface does not identify or list those accounts. Mutually blocked accounts and private accounts the reader does not follow are excluded, as are accounts that have disabled feed personalization. Dislikes lower the disliked post, but do not infer that its whole topic is unwanted. Reading/share interest uses at most one latest signal of each kind per post and decays with a 30-day half-life. Interest similarity uses normalized IDF-weighted word vectors and cosine similarity so common vocabulary and long posts do not dominate. Quoted original text can inform repost interests unless its author is blocked.

Score: 0.30 freshness + 0.35 interest affinity + 0.25 followed author + 0.05 mutual follow + 0.10 endorsement by a followed person + bounded engagement (0.15 votes + 0.15 commitments + 0.10 discussion + 0.10 feed-specific interaction). A personally disliked post loses another 0.70. Follower totals are never a popularity score. An endorsement is a followed person's public like or repost. Private saves still contribute to the aggregate supporter count and the saver's own interests, not friend endorsement.

Every fifth slot allows discovery outside followed authors and established interests when an eligible candidate is within 0.35 points of the best available candidate. Personally disliked posts are not discovery candidates; do not force weak discovery content above much more useful posts. Avoid three consecutive posts from one author when alternatives remain. Within that candidate window, subtract up to 0.12 points for maximum vocabulary overlap or a shared original/repost family among the last four selected posts. This MMR-inspired lexical heuristic reduces redundancy, not ideological similarity; it does not classify political beliefs. Recent feed exposure applies a small fatigue penalty, at most 0.10 points, based on distinct exposed days within a week. This makes room for similarly useful unseen posts without removing seen content.

New users get freshness/engagement plus author diversity; zero-history posts are eligible. After an account shows at least one positive topic interest, aggregated overlap can provide a modest starting signal while its personal history grows. Telemetry updates do not move the list currently being read. New navigation and explicit votes, saves, follows, replies or catalog changes can rerank it.

## Current limits and next evaluation

Profiles, votes, posts, replies, follows, reposts, and creator analytics use the server APIs. Feed activity is validated and deduplicated in Neon. Feed ordering and personal-interest calculations still run in the client using server-supplied content, the signed-in viewer's own preferences and activity, and eligible aggregated topic activity. These signals are useful for discovery, but they are not reliability or safety signals, and per-account limits cannot eliminate coordinated manipulation.

Evaluate relevance judgments, query success, position-adjusted CTR, useful reading, saves, author diversity and discovery coverage together. Popular engagement is not factual reliability; do not optimize solely for clicks, time spent, or agreement. Tune coefficients using real examples and controlled experiments rather than treating this first formula as final.


See [the November 2 discovery update](discovery.md) for full-corpus retrieval, page merging, live aggregate ranking inputs, media enablement, and current implementation limits.
