# Rebur improvement research

Reviewed November 2, 2026. These priorities combine the current implementation with the primary sources linked below. The priority order is an engineering recommendation, rather than a claim made by those sources.

## 1. Make local experiments easy to repeat

The new local mode includes sample profiles, an explicit network boundary, isolated drafts, and JSON export. Next, add named fixture sets (empty feed, private account, long reply chain, many posts), a reset action scoped to the sandbox, and validated import/export including media. Keep the passcode as a testing convenience. If access to the deployed test UI itself must be private, put server-side authentication or a protected preview deployment in front of it.

OWASP explains that browser storage is accessible to scripts and local users, and that URL paths do not isolate same-origin storage. The current storage names prevent accidental application mixing, but they are not a security boundary. [OWASP HTML5 Security](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html).

## 2. Make larger local tests more reliable

Media already uses IndexedDB; move the full local social graph there as well when fixtures grow. Currently the graph is serialized into localStorage on state changes, which is simple for small test sets but can become expensive and exceed its small quota. Add a storage-usage indicator, quota handling, optional persistent-storage requests, and cross-tab conflict detection before supporting multiple tabs editing the same sandbox. Keep user-controlled exports because persistence requests cannot guarantee that data survives a user clearing their browser.

MDN documents IndexedDB's support for files/blobs, Web Storage's approximately 5 MiB localStorage limit, quota exceptions, and eviction rules. [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API), [storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).

## 3. Scale discovery beyond the latest 100 posts

The current client requests `/api/posts?limit=100` and searches/ranks that downloaded set. As usage grows, older posts will fall out of discovery. Add cursor pagination and server-side search with a stable tie-breaker before tuning ranking further. Preserve the existing account, block, and audience checks on every result page. Benchmark representative fixtures and record search latency, missing-result rates, and duplicate results between pages. This recommendation comes from inspecting Rebur's own feed and search code.

## 4. Test mobile interaction and keyboard navigation

Review post-action buttons, composer controls, dialogs, and the reply sheet at narrow widths and with large text. Check target size/spacing, visible focus, focus restoration after closing dialogs, and whether sticky elements obscure focused controls. Add browser regression checks for the local/live separation and these key interaction flows.

WCAG 2.2 provides a minimum target size of 24×24 CSS pixels, subject to its spacing and other exceptions, and requires focused controls not to be fully hidden by author-created content. [Target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum), [focus not obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum).

## 5. Verify the operational path before expanding media uploads

Public attachments were subsequently enabled at the user’s request. Rebur retains its private upload reservations, moderation queue, and video processing. Before expanding media usage, verify actual file signatures and decoding rather than relying on declared MIME types; enforce pixel dimensions, duration, byte, account, and request limits; and document retry behavior, cleanup of orphaned uploads, moderation capacity, and storage/egress cost limits. Start with a small allowlist and small rollout. Existing uploads should remain private until the configured checks pass.

OWASP recommends layered extension/type/signature validation, upload-size limits, authorized uploads, generated storage names, and storage separated from the application web root. [OWASP File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).
