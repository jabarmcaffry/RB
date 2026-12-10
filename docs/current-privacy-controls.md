# Current privacy controls

Reviewed November 24, 2026. This supersedes older descriptions of global under-18 activity restrictions and under-16 autoplay restrictions. It documents the implemented U.S.-focused beta controls, not a certification of worldwide legal compliance.

## Active rules

| Situation | Implemented behavior | Basis |
| --- | --- | --- |
| Known teen in an ordinary resolved U.S. state | Normal personalization and autoplay preferences; optional analytics can be switched off. No blanket teen restriction | No universal U.S. rule establishing the previous three restrictions was identified |
| Known minor in California | The general For You feed is chronological. Direct searches, selected posts and Following remain available. The teen cannot enable a personalized feed using their own checkbox | Current SB 976 personalized-feed requirements for covered services without verified parental consent. [California DOJ](https://oag.ca.gov/sb976), [September 2025 Ninth Circuit opinion](https://cdn.ca9.uscourts.gov/datastore/opinions/2025/09/09/25-146.pdf) |
| Known 13–17-year-old in New York | Personalization and optional activity analytics each need an independently selected, informed opt-in. No automatic popup, prechecked choice or account-access penalty. Either choice can be withdrawn in settings | The Child Data Protection Act has been effective since June 20, 2025. Its restrictions and consent exceptions apply separately from the SAFE for Kids feed rules. [NY AG implementation guidance](https://ag.ny.gov/child-data-protection-act-guidance), [GBL 899-ff](https://www.nysenate.gov/legislation/laws/GBS/899-FF) |
| Location unavailable or birthday missing | The UI identifies an eligibility/location problem. It does not present an unconfirmed location as a finding that a particular state's law applies. Optional processing cannot silently assume the person is an unrestricted adult. Sign-in and ordinary browsing stay available | Operational uncertainty; resolve the missing information rather than invent a legal classification |
| Autoplay | A normal preference. There is no age-based lock or automatic future activation | California AB 1709 has a future effective date relative to this review. It has not been activated in this implementation |

New York's later SAFE for Kids rules are not used as a reason to disable the beta's feed. They have a future effective date and include a small-platform exemption and coverage tests. [Final rules, particularly 700.1(q) and 700.2(c)](https://ag.ny.gov/safe-for-kids-act-final-rule). Other proposed or future provisions in older research notes are likewise not active configuration.

The higher signup-age map previously copied multiple platforms' account ages. Those ages are not themselves proof of a mandatory age floor for Rebur. Removed the unsupported automatic floors. Retained Australia's current under-16 account restriction for age-restricted social-media services. Other territorial consent, supervision, and service-coverage questions require their own assessment; the change is not a claim that those jurisdictions lack rules. [Australian regulator](https://www.esafety.gov.au/about-us/industry-regulation/social-media-age-restrictions).

## Implementation

- `server/privacy-policy.mjs` separates personalization, analytics, and playback decisions. It contains no calendar switch that activates a future law.
- `server/region-policy.mjs` resolves country/state inside a request. For public Render ingress it uses the documented edge IP header; direct deployments use the connection IP. It ignores browser-supplied country/state claims. An optional account-region allowlist remains independent of feature rules.
- Without a custom licensed City database, production downloads the monthly DB-IP Lite City database. Visitor IPs are looked up locally and are not sent to DB-IP. The required attribution link is included. Downloads are bounded, temporary files are removed, and the database is refreshed. Its state/province names are normalized to codes. IP location is an estimate, not proof of residence or a complete solution to circumvention. [License and data format](https://db-ip.com/db/download/ip-to-city-lite), [Render ingress guidance](https://render.com/articles/host-pocketbase-on-render).
- `user_accounts.privacy_choices` stores purpose, grant/withdrawal, notice version and timestamp separately from general preferences and Terms acceptance. Choice changes are audited. A birthday correction clears previous activity consent choices for renewed assessment.
- `server/http/public-api/state.mjs` locks the account and enforces permissions when saving activity. A forged ordinary settings save cannot grant consent, restore revoked analytics or bypass a birthday change. Analytics granted later does not import earlier personal-history events into analytics. The user's underlying preference is separate from whether it is currently permitted.
- `server/http/public-api/account.mjs` exposes explicit choice and withdrawal endpoints. Analytics withdrawal removes that account's stored analytics events. Personalization withdrawal clears its saved personalization history. Access to ordinary browsing, posting, likes and follows is not conditioned on either optional grant.
- `src/PrivacyChoices.tsx` shows a separate purpose-specific notice only where consent is required. Elsewhere these remain ordinary controls. The notice states what activity is collected, its purposes, the optional nature of the choice and how to withdraw it. A user enters this flow from settings; it does not repeatedly solicit consent. It is not a verified-parent consent flow.
- The client starts optional activity only after permissions/preferences load and rechecks an unresolved location. A request that fails to load preferences does not overwrite them with defaults. Autoplay remains independently selectable.
- The Terms, Privacy Policy and Community Guidelines were reviewed together. The broad mandatory teen wording was replaced with current, conditional rights and feature rules. Existing community standards remain Rebur's content rules; they are not presented as blanket statutory requirements.

## Boundaries

Verified parental consent is not yet supported. The covered California personalized teen feed remains unavailable until an appropriate verification flow exists. A teen's agreement, a birthday entry or a parent email alone is not represented as verified parental consent.

Retention cleanup, broader privacy-request exports, account erasure and provider settings remain separate findings in `privacy-data-inventory.md`. These changes do not certify those processes or establish applicability of every international or state law. Review the current law and service facts before changing an active restriction or adding a new one; no speculative restrictions should be scheduled by date alone.
