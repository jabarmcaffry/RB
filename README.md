# Rebur

A React and TypeScript discussion app with a separate host-routed admin client and Node API.

## Local development

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
```

Use Node.js 22.22 or newer. Use `/local` for browser-only testing without backend services during development. Production disables `/local`; separate preview deployments can explicitly enable it with `REBUR_DEPLOY_ENV=preview` at build and runtime. The regular app's auth, feeds, search, reports, moderation, and media APIs require the deployment services documented in [platform deployment](docs/admin-platform.md).

For browser-only testing, open `/local` and enter **0626**. Sample profiles, posts, interactions, and media stay on this device, separate from the live app. Photo and video attachments are enabled on the regular app through the private upload and moderation workflow; local media stays browser-only. Posts allow 2,000 characters in both modes. See [local testing](docs/local-testing.md) and [improvement research](docs/app-improvements-research.md).

For You includes a remembered Following filter, and search can surface replies and older conversations with pagination. See [discovery improvements](docs/discovery.md).

## Deploy

Use the repository `Dockerfile` for the Render web service and background worker. Point `www.rebur.net` and `admin.rebur.co` to the web service. The web service applies Neon migrations at startup and runs the media worker unless `MEDIA_WORKER_MODE=external`; for a separate worker, use `npm run media-worker`. Configure Neon, Resend, R2, and OpenAI through Render environment settings. Admin access uses a verified Rebur company email and an emailed sign-in code. See [deployment instructions](docs/admin-platform.md) and [.env.example](.env.example).

## What is implemented

- Email/password account signup and login with verified email, Resend verification/reset messages, expiring single-use action tokens, secure cookies, and Neon sessions.
- Company-email admin sign-in with an emailed one-time code, role-checked APIs, moderation queue, reports, enforcement, appeals, restricted case metadata, audit logs, and health reporting.
- Authenticated report intake and private R2 upload reservations with held moderation cases.
- Shared public text feed, profiles, follow requests, blocks, replies, likes, reposts, reports, notifications, and creator analytics backed by Neon; post text and media are reviewed together.
- Neon-backed job outbox and a Render worker for quarantined uploads and FFmpeg Fast Start video processing with `ffprobe` verification.
- OpenAI Moderation signals on submitted posts, with open whole-post reviews; restricted child-safety material is rejected before provider calls.

## Boundaries

Public accounts and social content are stored in Neon and are not restored from browser storage. Posts and repost commentary can be public while awaiting one whole-post review covering the text and every image/video together. Uploads must finish processing. Cleared text and images can publish while whole-post review remains open; flagged or unchecked submissions and all videos require human review first. Narrow adult, nonsexual public-interest exceptions require a separate administrator attestation and remain search-only, excluded from recommendations, Surprise Me, and indexing. Admin decisions approve, hold, or remove the entire post. Reply text retains its automated moderation flow. Paid promotion stays unavailable until a billing provider and campaign delivery are configured. Personalized ranking remains a client-side calculation over server-supplied content and the signed-in viewer's saved preferences and activity.

## Repository layout

- `src/`: public React client and admin client under `src/admin/`.
- `server.mjs`: Node server and host/API routing.
- `server/admin-auth.mjs`, `server/admin-api.mjs`: admin identity, role enforcement, and API.
- `server/public-auth.mjs`, `server/public-posts.mjs`, `server/public-reports.mjs`, `server/public-media.mjs`: public account, post, report, and upload APIs.
- `server/storage.mjs`, `server/detectors.mjs`, `server/media/`: Cloudflare R2, OpenAI Moderation adapter, and FFmpeg processing.
- `server/migrations/`, `scripts/`: Neon schema, migration command, and background worker.
