# Local testing

Run `npm run dev`, then open http://127.0.0.1:5173/local and enter **0626**. The same `/local` route is available on a deployed build after deployment.

- The passcode is checked before mounting the public app or loading its data. Reloading the page or pressing **Lock** requires it again; internal navigation stays unlocked.
- A separate set of sample posts and profiles is provided, with Local Tester selected. Use **Switch account** to try another sample profile or create a test profile without an email/password.
- Posts, replies, likes, follows, settings, reports, and activity are saved in this browser under `rebur.sandbox.v1`. Main-app startup does not erase this storage.
- Images and videos are saved as browser-local files in IndexedDB (`rebur-sandbox-media`) and displayed using temporary object URLs. They are never sent to Neon, R2, moderation providers, or the upload worker.
- Composer drafts have a separate `local:` account prefix. Main-app drafts use the signed-in account ID and remain separate. Drafts saved during the earlier media pause are restored if no current draft exists.
- Email, push, and sign-in-security controls are previews. They do not register subscriptions, request notification permission, send mail, or affect a live account.
- Local reports remain on the device. Analytics and boost previews use only local test activity.
- The original post layout is retained. Search reply previews and ordinary reply previews show the author’s avatar, name, username, timestamp, and a direct link into the conversation.
- Replies can be reposted with or without a comment and undone using the source reply’s repost button. These reposts and their independent discussions remain in local browser storage. Reply reposts are also available in the regular app, through its normal visibility and moderation checks.
- **Settings → Your data → Export** downloads the local test state. The JSON does not include the binary media files.

Local routes and copied post links retain `/local`. Public-client network requests are rejected in local mode, including when testing at `www.rebur.co/local`. This mode still loads the application assets from its host; it is not an offline installation.

This is a testing passcode gate, not server authentication or encrypted storage. The passcode is part of the downloadable client, and someone with browser/device access can inspect local test data. Use sample information. Clearing browser site data removes local posts and media; storage failures produce an on-screen error.

## Media on the main app

`src/features.json` controls `publicMediaUploads`, currently `true`, for both client and server. Photo/video attachment controls are visible and new/resumed uploads and media posts use the existing private storage, processing, and moderation workflow. Local media is still stored only in this browser.

Posts and repost comments allow 2,000 characters in both modes, with a shared client/server configuration in `src/content-limits.json`. This is a character limit, not a word limit. Existing posts are preserved.

## Verification

- `npm test` covers local URL generation/parsing, local state restoration and separation, blocked requests on the production hostname, and enabled public media uploads.
- `npm run build` checks TypeScript and builds the production app.
- Browser checks cover the wrong/correct passcodes, local publication with an image, refresh persistence, account switching, and settings.
