# Rebur production-readiness pass

## Product direction

Rebur keeps its existing monochrome, editorial social-feed design: compact typography, neutral black/white/gray surfaces, clear hierarchy, restrained motion, and interaction feedback through inline sheets/toasts instead of disruptive navigation.

## Audit findings

- Profiles currently use initials-only avatars; the local media store already supports IndexedDB blobs, but profile media is not modeled or editable.
- Posts and replies support media attachments, likes, replies, reposts, saves, follows, blocks, notifications, reports, search, account security, privacy, and data export.
- The account/settings surface has the core controls but needs profile media and clearer media/account affordances.
- Public media upload infrastructure exists and should be reused rather than introducing a second upload system.
- Direct messaging, lists, and a full social graph management page are not currently represented as complete product surfaces; these remain follow-up outcomes unless their backend contracts already exist.

## Implementation scope for this pass

1. Add first-class profile avatar metadata to the client model and local persistence.
2. Add an accessible profile editor photo picker with image type/size validation, preview, remove, save, and loading/error states.
3. Render avatar images consistently everywhere with initials fallback and object-URL cleanup.
4. Keep profile header, settings account card, notifications, reply cards, search people, and feed author rows visually consistent.
5. Add regression coverage for avatar migration/defaults and profile editor behavior where practical.
6. Audit and polish high-friction social settings without changing existing post/reply/repost semantics.

## Follow-up backlog

- Public profile avatar upload using the existing moderated media pipeline and a profile-media relation.
- Direct messages with privacy controls, conversation list, unread state, and abuse/report handling.
- Dedicated followers/following pages with search, remove-follower, and follow-request management.
- Account deactivation/deletion confirmation and session revocation UX.
- Accessibility pass for keyboard focus, reduced motion, and screen-reader labels across all social sheets.
