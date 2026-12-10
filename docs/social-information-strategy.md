# Rebur: balancing social connection and useful information

Implementation update: the subsequent [discovery improvements](discovery.md) add Following, reply search, full-corpus server retrieval, and pagination. The assessment below records the system at the time of the research review.

Research and code review: November 2, 2026. This is a product assessment and proposal; no application behavior was changed for this review. I inspected the current client, ranking, search, public-post API, account-state flow, and existing ranking research. I did not inspect production usage data or conduct user interviews.

## Recommendation

Rebur should make a useful discovery the beginning of a relationship, and make conversations useful to future readers. An example: someone searches for advice about a career change, finds a thoughtful personal account, asks a follow-up, follows the contributor, and returns later to share their own outcome. That is a coherent social-and-information product loop.

Balance should depend on the person's current purpose. Searching for an answer, catching up with followed people, and browsing unfamiliar ideas are different tasks. A fixed 50/50 split between supposedly social and informational posts would be a design hypothesis with little justification, and many posts serve both purposes anyway.

## What the research supports

1. **Social questions often have informational and relational motives together.** Morris, Teevan, and Panovich's CHI 2010 survey examined why people ask their networks instead of using conventional search. Its discussion of contextual knowledge, trust, and subjective questions supports testing a search-to-conversation flow. It is an older survey of a particular population, not validation of Rebur's proposed interface. [Paper and abstract](https://www.microsoft.com/en-us/research/publication/what-do-people-ask-their-social-networks-and-why-a-survey-study-of-status-message-qa-behavior/), [full paper](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/chi10-social.pdf).

2. **Relationship value depends on the interaction.** Burke and Kraut's 2016 panel study associated receiving tailored, composed messages from strong ties with improved well-being; receiving one-click feedback and viewing broadcasts did not show that association. This observational finding supports giving thoughtful replies and ongoing relationships product attention. It does not establish that any reply causes well-being benefits or that likes have no value. [Published article](https://academic.oup.com/jcmc/article/21/4/265/4161784), [author-hosted manuscript](https://thoughtcrumbs.com/publications/burke_kraut_jcmc_2016.pdf).

3. **Novel information can arrive through less familiar people.** Bakshy and colleagues' WWW 2012 field experiment found stronger ties individually more influential, while abundant weak ties accounted for much novel-information diffusion. Preserve opportunities to discover unfamiliar contributors alongside familiar people. These findings concern sharing on Facebook, not information accuracy or an optimal discovery percentage. [Research paper](https://arxiv.org/abs/1201.4145).

4. **Activity and satisfaction can diverge.** Milli and colleagues' 2025 preregistered Twitter audit found engagement ranking amplified hostile political content relative to chronological ranking, while participants did not prefer the selected political tweets. Ranking by stated preferences had its own trade-offs, including potential reinforcement of congenial views. Rebur should combine behavioral signals with explicit feedback and diversity checks. The study is context-specific and does not establish long-term effects on Rebur. [PNAS Nexus study abstract](https://pubmed.ncbi.nlm.nih.gov/40070432/).

5. **Accuracy deserves a distinct design path.** Pennycook and colleagues' 2021 experiments found that directing attention toward accuracy improved subsequent news-sharing quality. A limited prompt before resharing a factual claim is worth testing; prompting on every casual post would be a different, unvalidated intervention. Source links and personal-experience labels provide context but are not verification. [Nature study](https://www.nature.com/articles/s41586-021-03344-2), [abstract](https://pubmed.ncbi.nlm.nih.gov/33731933/).

6. **Explicit feed choice is a practical pattern.** Bluesky documents Following, Discover, and community-created feeds, and its January 2026 product note continues to prioritize finding people and worthwhile discoveries. This illustrates user control as a product approach; the company's statements are not independent evidence that this solves information quality or well-being. Rebur can test a simple Following filter without adopting an entire custom-feed marketplace. [Feed overview](https://bsky.social/about/blog/09-04-2024-welcome), [2026 product note](https://bsky.social/about/blog/01-26-2026-whats-next-at-bluesky).

## Assessment of the current system

The foundation is promising. Search and For You already represent two complementary intentions. Posts retain author identity, profiles, replies, follows, saves, and reposts, so information is connected to people. Search uses query coverage and BM25-style relevance, with bounded engagement adjustments; follower totals do not determine search relevance. Ranking includes repeated-author and nearby-duplicate safeguards, conditional discovery opportunities, and an option to disable interest personalization. A dislike targets the particular post rather than rejecting its entire topic. These are sensible starting choices, not measured proof of user benefit.

There are six important gaps:

| Current observation | Implication for balance | Proposed next step |
| --- | --- | --- |
| Search is the default entry for guests and new public accounts; signed-in navigation offers Search and For You. | The entry can feel more like a search tool than a place with ongoing human activity. | Keep search prominent; test a small, meaningful preview of active conversations or introductions for newcomers. Avoid adding a crowded dashboard. |
| Following has been merged into For You. Followed authors receive a score bonus, with no guaranteed presence. | Following someone creates an expectation the blended ranking may not fulfill. | Add a Following filter within For You, show eligible posts newest first, and remember the person's preference. |
| Search indexes post text from the fetched client corpus. The public list API caps a page at 100 and the current client fetch has no cursor traversal. Replies are not indexed as independent searchable content. | Older knowledge and good answers in replies can be hard to find. | Search the full authorized corpus on the server, including replies with their original thread context. Add pagination. |
| Votes, supporters, reply participants, reading, and clicks contribute to a variable called `quality`. | These are activity and interest signals; an argument or a misleading post can also attract them. | Treat the score as engagement evidence. Add sampled usefulness/satisfaction feedback and evaluate factual claims separately when appropriate. |
| A thumb-up both signals “show me more” and updates a public like. | Appreciation, agreement, usefulness, and recommendation preference can become conflated. | Keep Like for appreciation; test a separate More/Less control in the post menu and occasional usefulness questions. Avoid adding a row of competing scores. |
| The ranking functions expect multi-account likes, saves, reposts, and activity, but the public merge mainly supplies counts and the current viewer's like state; account state is viewer-specific. | Some intended friend-endorsement and collaborative signals lack the full inputs in the live path. A rich local fixture can overstate live behavior. | Audit live candidate and signal coverage. Compute authorized aggregates server-side and return only the summaries needed. Do not expose private saves or reading histories. |

Evidence locations: `src/shared/routing/navigation.ts` (`defaultTab`, Following remapping); `src/app/App.tsx` (`mergePublicContent`, the `limit=100` fetch, vote actions, account-state merge, navigation); `src/features/discovery/search.ts` (`buildSearchIndex`, `searchPosts`); `src/features/discovery/ranking.ts` (`postSignals`, collaborative interests, `friendEndorsement`, `quality`, candidate selection); `server/http/public-api/posts.mjs` (list limit and returned like fields); `server/http/public-api/state.mjs` (viewer account state). The live-input assessment follows these inspected paths; it is not a measurement of production ranking outcomes.

## The experience I would aim for

Keep one post system and one conversation history. Give it three clear ways to enter:

- **Search:** answer the current question. Rank by relevance, useful context, and dates when time matters. Provide links into the actual replies and original discussion. A familiar author can be useful context without automatically outranking a better match.
- **For You:** discover worthwhile people, experiences, questions, and information. Include ordinary personal updates, humor, and unfinished ideas; an informative essay should not become the admission price for participation. Explain recommendations in simple terms when the underlying reason is available.
- **Following filter:** reliably catch up with people the reader chose. Discovery remains available in For You rather than silently replacing that explicit intent.

Lightweight topic following would connect the two major surfaces: save a search or follow a topic, meet recurring contributors there, and continue seeing their work. Start with a few understandable topic controls. Followed topics should remain distinct from inferences made from a single click or controversial post.

Posting should stay easy. Optional prompts such as Ask, Share an experience, or Discuss could help the composer when relevant, but should not require taxonomy decisions before a person can speak. A source field, dates, and transparent edits help factual posts. Personal experience, opinion, and a linked factual source should remain visibly distinguishable. Neither a source badge nor an author-selected “answered” marker establishes correctness.

Give useful conversations a longer life. Let people save a strong reply, reopen the surrounding thread, and see an author's later update. An optional author-written takeaway can make a long thread easier to revisit while preserving the replies, disagreement, attribution, and corrections. Avoid automatically presenting a generated synthesis as an agreed answer.

Contributor feedback should include people helped and worthwhile responses, alongside reach. Preserve privacy through aggregate reporting and minimum reporting thresholds. A quieter, successful exchange should have value even if it never produces a large public counter.

The current text-only attachment policy on the regular app is a reasonable scope choice while these fundamentals are tested. It does not by itself establish a balanced community or good information quality. Keep `/local` for repeatable interaction testing; audience behavior needs a real pilot.

## Measure the two purposes separately

| Purpose | Useful measures | Failure to watch |
| --- | --- | --- |
| Find information | Optional “Did you find what you needed?”, relevance judgments, successful return to a saved answer, appropriate date/source context | Long sessions caused by failed searches; stale or misleading results |
| Build connections | Optional “Was this interaction worthwhile?”, reply satisfaction, consensual continuing exchanges, reasonable visibility for followed authors | More replies caused by harassment, disputes, or notification pressure |
| Connect both | Useful discovery followed by a worthwhile conversation; returning to a contributor after receiving help | Treating every follow or reply as evidence of satisfaction |
| Preserve choice and variety | Coverage of new and established contributors, redundant-result rate, understanding of feed controls, mute/block/report trends | Token diversity, forced weak recommendations, or domination by a small group |

Use different feedback for different session intentions. A short search session can be successful, and an enjoyable personal update can be successful without teaching anything new. Sample feedback rather than interrupting every visit. Retention and time spent should be interpreted alongside these outcomes.

## Priority order

1. **Make the product promise dependable:** full-corpus search, searchable replies, and a live-data audit for recommendation inputs. These address functionality rather than speculative coefficient tuning.
2. **Make following dependable:** test a Following filter and simple topic following while keeping the existing two main navigation destinations.
3. **Test the combined loop:** recruit participants from one or two communities, give them information-seeking, social catch-up, and mixed tasks, and observe where useful posts become worthwhile exchanges. Small usability sessions identify problems; they cannot establish population-level ranking improvements.
4. **Tune against both outcomes:** once usage is sufficient, compare feed designs with predefined usefulness and connection measures, plus privacy and safety guardrails. Change one major component at a time and include new users and quieter contributors. Choose sample size based on the effect worth detecting and observed variability, rather than an arbitrary universal number.

My assessment is that Rebur has a clear opportunity as a place where people discover useful perspectives and develop relationships around them. Its current design expresses the discovery goal more strongly than the continuity goal. Improve reliable following, findable answers, and direct experience measurement before adding substantially more ranking complexity.
