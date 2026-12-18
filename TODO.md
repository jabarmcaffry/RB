# Rebur production-readiness outcomes

- [x] Profile photos: local photo selection, crop/normalization, preview, removal, persistence, initials fallback, and shared avatar rendering.
- [x] Profile photos: public moderated upload path, profile metadata, approved-photo read route, private-profile access checks, and review fallback.
- [x] Profile connections: followers/following lists with loading, pagination, privacy checks, retry states, and direct follow/unfollow actions.
- [ ] Direct messages: the interface (conversation list, thread, new message, filters, requests) is built as a design preview in `src/features/messages`; still needed: storage, sending, privacy controls, real unread state, and report/block handling.
- [x] Account lifecycle: scheduled deletion with explicit confirmation, session cleanup, and a cancel window (Settings > Account).
- [ ] Accessibility and responsive polish: keyboard/focus audit, reduced-motion coverage, and mobile interaction review across social sheets.
- [ ] Production verification: typecheck, tests, build, and local preview smoke test after each feature group.
