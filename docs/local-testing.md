# Local testing

Run `npm run dev`, then open http://127.0.0.1:5173/local and enter **0626**. Production deployments return 404 for `/local` and all its subpages, before serving the application. Client navigation also rejects those routes before loading test data.

For a separate development or preview deployment, set `REBUR_DEPLOY_ENV=preview` (or `development`) at both build time and runtime. Docker builds accept `--build-arg REBUR_DEPLOY_ENV=preview`; the image retains that setting. Standard Docker builds default to `production`. Unknown deployment names disable local testing. `npm run dev` enables it automatically unless `REBUR_DEPLOY_ENV=production` explicitly disables it. Changing a deployed build's runtime setting alone cannot enable its disabled client.

- The passcode is checked before mounting the public app or loading its data. Reloading the page or pressing **Lock** requires it again; internal navigation stays unlocked.
- A separate set of sample posts and profiles is provided, with Local Tester selected. Sign out and choose **Join** to select another sample profile or create a test profile without an email/password.
- Posts, replies, likes, follows, settings, reports, and activity are saved in this browser under `rebur.sandbox.v1`. Main-app startup does not erase this storage.
- Images and videos are saved as browser-local files in IndexedDB (`rebur-sandbox-media`) and displayed using temporary object URLs. They are never sent to Neon, R2, moderation providers, or the upload worker.
- Composer drafts have a separate `local:` account prefix. Main-app drafts use the signed-in account ID and remain separate. Drafts saved during the earlier media pause are restored if no current draft exists.
- Email, push, and sign-in-security controls are previews. They do not register subscriptions, request notification permission, send mail, or affect a live account.
- Local reports remain on the device. Analytics and boost previews use only local test activity.
- The original post layout is retained. Search reply previews and ordinary reply previews show the author’s avatar, name, username, timestamp, and a direct link into the conversation.
- Replies can be reposted with or without a comment and undone using the source reply’s repost button. These reposts and their independent discussions remain in local browser storage. Reply reposts are also available in the regular app, through its normal visibility and moderation checks.
- **Settings → Your data → Export** downloads the local test state. The JSON does not include the binary media files.

Local routes and copied post links retain `/local`. Public-client network requests are rejected in local mode on every hostname. This mode still loads the application assets from its development or preview host; it is not an offline installation.

This is a testing passcode gate, not server authentication or encrypted storage. The passcode is part of the downloadable client, and someone with browser/device access can inspect local test data. Use sample information. Clearing browser site data removes local posts and media; storage failures produce an on-screen error.

## Media on the main app

`src/features.json` controls `publicMediaUploads`, currently `true`, for both client and server. Photo/video attachment controls are visible and new/resumed uploads and media posts use the existing private storage, processing, and moderation workflow. Local media is still stored only in this browser.

Posts and repost comments allow 2,000 characters in both modes, with a shared client/server configuration in `src/content-limits.json`. This is a character limit, not a word limit. Existing posts are preserved.

## Verification

- `npm test` covers deployment opt-in rules, production 404s before the SPA fallback, local URL generation/parsing, local state separation, blocked service requests, and enabled public media uploads.
- `npm run build` checks TypeScript and builds the production app.
- Browser checks cover the wrong/correct passcodes, local publication with an image, refresh persistence, choosing local profiles, and settings.
