# Evidence behind Rebur ranking v2

Researched October 11, 2026. The goal is useful human perspectives, successful searches, and worthwhile discovery for readers and contributors. Optimizing minutes spent or clicks alone would not establish any of those outcomes. Research informs design choices; it does not validate our exact coefficients, prove causal benefits on Rebur, or certify factual accuracy.

## Evidence and practical decisions

| Primary research | Finding and scope | Rebur decision |
| --- | --- | --- |
| [Joachims et al., SIGIR 2005](https://www.cs.cornell.edu/people/tj/publications/joachims_etal_05a.pdf) | Eye-tracking and ranking interventions found informative but biased clicks; relative click preferences were more reliable than interpreting clicks as absolute relevance judgments. | Keep text relevance dominant. Give brief clicks less weight than qualified reading; use position buckets and a baseline excluding the candidate itself. Buckets reduce some bias but do not prove it is removed. |
| [Kim et al., WSDM 2014](https://www.microsoft.com/en-us/research/publication/modeling-dwell-time-to-predict-click-level-satsifaction/) | Page length, topic and readability affect the dwell time associated with satisfaction. A single threshold ignores those differences. | Replace fixed 15-second reading with a bounded length-adaptive threshold, including visible quoted text and a media floor. We do not yet estimate readability or actual video viewing. |
| [Muchnik, Aral & Taylor, Science 2013](https://snap.stanford.edu/class/cs224w-readings/muchnik13bias.pdf) | A randomized experiment on a social news site found prior ratings could influence later votes, including positive herding. This is not proof that every vote on every platform has the same bias. | Keep votes capped and smoothed. Count unique supporters across actions, not a sum treating one person's repeated commitment as several people's evidence. Do not call votes a truth score. |
| [Chaney, Stewart & Engelhardt, RecSys 2018](https://arxiv.org/abs/1710.11214) | Simulations showed feedback from algorithm-influenced exposure could homogenize behavior without increasing utility. | Maintain qualified discovery and reduce repeat exposure and redundant neighboring posts. Deduplicate a visitor's collective contribution across repeat days. Real user experiments are still needed. |
| [Carbonell & Goldstein, MMR research](https://kilthub.cmu.edu/articles/journal_contribution/The_Use_of_MMR_and_Diversity-Based_Reranking_in_Document_Reranking_and_Summarization/6610814) | Combining relevance with novelty can reduce redundant retrieved material. | Use a modest lexical-overlap penalty among nearby feed candidates, within a bounded score window. Search keeps its relevance order; reply context filtering is unchanged. |
| [Christakopoulou et al., satisfaction research](https://research.google/pubs/reward-shaping-for-user-satisfaction-in-a-reinforce-recommender/) | Explicit experience surveys can provide information complementary to interaction data; the work evaluated satisfaction-aware recommendations. | Reading, clicks, saves and shares stay interest proxies. Plan opt-in helpfulness assessments during testing instead of asserting that engagement proves satisfaction. We did not implement RL or predicted survey scores. |

## Psychology relevant to Rebur

An action can have several meanings. Someone may dislike a claim while remaining interested in the topic; they may read to disagree, share to criticize, or finish a short answer quickly. Those interpretations are product reasoning consistent with the measurement limitations above, not a claim that our code detects motive. Consequently:

- Dislike lowers that post; it no longer negatively trains every word in the post as a topic preference. A distinct “not interested in this topic” control could later capture that intent explicitly.
- Personal interest and collective discovery are separate. Your actions can help an eligible post reach new people, but your personal taste is not everyone else's taste.
- Supporting actions from an identified author do not boost their own collective score. A reader's save/share/repost counts as one supporter while remaining distinct evidence for their personal interests.
- Topic diversity is not forced disagreement or ideology classification. The feed makes room for different material among reasonably strong candidates, and retains followed people.
- No political, emotional or sentiment keyword blacklist was added. Engagement caps limit influence without deciding which opinions people should hold.

## What changed in implementation

1. Length-adaptive visible reading threshold: 8–45 seconds, media minimum 15 seconds. The formula is an initial heuristic, not a measured Rebur reading-speed model.
2. Qualified interaction: brief clicks get quarter credit, repeat visitors contribute one effective observation, age decay reduces stale feedback, and the candidate cannot define its own position baseline.
3. Unique supporters across saves/shares/reposts; identified authors' self-actions are excluded from collective votes, supporters, and interaction feedback.
4. Generic search freshness maximum lowered to 2%; explicitly current queries retain 4%. Opening mentions retain their 6% maximum. Coverage and BM25 remain dominant.
5. IDF-weighted cosine interests replace the ad hoc vocabulary normalization. Repeat reading/sharing of one post cannot pile up unlimited personal evidence.
6. A dislike targets the post rather than its whole topic. Private saves do not create friend endorsements.
7. MMR-inspired nearby redundancy penalty, bounded discovery eligibility, and modest repeated-exposure fatigue improve feed variety while preserving useful candidates.

## Evaluation before further tuning

The automated tests establish behavior and invariants, not improved human satisfaction. Once shared storage and sufficient participants exist, compare v1 and v2 with controlled tests and explicit relevance judgments.

| Goal | Measurement | Guardrail |
| --- | --- | --- |
| Find useful perspectives | Human relevance grades and nDCG@10 on a fixed query set; optional “Did you find what you needed?” responses | Include narrow, broad, timeless and current queries, short posts and late body matches; do not reward extra time spent as success. |
| Worthwhile discovery | Optional usefulness judgments, saves after reading, qualified visits | Record position and exposure; evaluate beyond raw CTR. A copied link is not evidence anyone received or liked it. |
| Contributor opportunity | Unique eligible authors shown, new-author exposure, distribution of exposure | Track relevance alongside exposure. Do not promise equal exposure regardless of relevance. |
| Variety with continuity | Adjacent duplicate rate, unique authors/topics per session, repeat-exposure rate | Verify followed people remain represented; do not inject weak posts simply to meet a diversity quota. |
| Respect intent | Responses after dislikes; explicit topic preference controls if added | A disliked opinion must not wipe an entire topic from discovery. |
| Sustainable platform | Returning satisfied readers, successful searches, constructive contributor participation | Retention is useful only alongside satisfaction; avoid using argument length as the primary objective. |

Create blinded query judgments before adjusting coefficients. Compare individual signals through ablations, and evaluate different post lengths, devices, new/established authors, and low-history viewers. Exploration experiments must log their selection probability before propensity-weighted evaluation; the current deterministic discovery slot is not randomized exploration. Coarse position buckets alone cannot make an observational click dataset unbiased.

Keep tuning transparent in versioned docs. Feed activity is now sent to Neon, validated against posts the account can view, rate-limited, and deduplicated by account/post/kind/context/day. This supports shared measurement, but account-level rate limits cannot eliminate coordinated manipulation; use it as a ranking signal, not a truth or safety signal.
