# Settings

Open Settings from the account menu or the local-preview footer link. `/settings` opens Profile; `/settings/appearance`, `/settings/feed`, `/settings/notifications`, `/settings/privacy`, and `/settings/data` deep-link to individual sections. Section navigation replaces the current history entry so Back returns to the page before Settings.

| Section | Working controls |
| --- | --- |
| Profile | Edit name/bio, choose Search or For You as the default page, switch local profile, sign out, and confirm deletion of the current local profile. |
| Appearance | Light, dark, or device theme; larger post/reply text; reduced motion. Guests can also change these. Device reduced-motion settings are always respected. |
| Feed & media | A simple Personalized recommendations switch, plus loading video details on demand. |
| Notifications | Enable/disable new reply notices and new-post notices from followed people; mark existing notifications read. Preferences are evaluated for the recipient, not the person posting. |
| Privacy & blocking | Review and unblock people; read the current privacy information. |
| Data & about | Export browser data as JSON, view About/Guidelines, and confirm resetting all local data and media. |

Preferences are persisted per local profile in the existing browser data model. Guest appearance settings use a separate key. Existing data keeps default behavior when settings are absent; malformed settings preserve the original stored data for export through the existing storage-warning flow.

The UI does not expose individual ranking inputs or a separate reading-history control. Disabling personalized interests does not make the feed chronological: follow relationships, collective signals, recency and qualified discovery still apply.

Deleting a local profile removes its posts, replies, votes, saves, follows, blocks, preferences, reports, notices and telemetry. Other profiles and their independent quoted posts remain; quotes referring to a removed original become unavailable. Owned attachment files are removed from IndexedDB; failures are reported rather than silently claiming all files were removed. Reset removes all profiles, drafts and media and restores the seed data.

JSON export includes settings and activity from this browser, but excludes the photo/video blobs held separately in IndexedDB. Export is a backup file; an import/restore workflow is not implemented yet.

These are local prototype controls. Online sign-in, passwords, email changes, two-factor authentication, account recovery, device sessions, email notifications and push subscriptions need the shared backend/authentication system. The UI does not present nonfunctional controls for those services.
