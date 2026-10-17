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

Use Node.js 22.22 or newer. The local public app can run without backend services. Server-backed auth, reports, moderation, and media APIs require the deployment services documented in [platform deployment](docs/admin-platform.md).

## Deploy

Use the repository `Dockerfile` for the Render web service and background worker. Point `www.rebur.co` and `admin.rebur.co` to the web service. Set the worker start command to `npm run media-worker`. Run the migration with a direct Neon URL, then provision the first OIDC administrator. Configure Resend, R2, OIDC, and OpenAI through Render environment settings. See [deployment instructions](docs/admin-platform.md) and [.env.example](.env.example).

## What is implemented

- Email/password account signup and login with verified email, Resend verification/reset messages, expiring single-use action tokens, secure cookies, and Neon sessions.
- Admin OIDC/PKCE login, role-checked APIs, moderation queue, reports, enforcement, appeals, restricted case metadata, audit logs, and health reporting.
- Authenticated report intake and private R2 upload reservations with held moderation cases.
- Shared public text feed, profiles, follow requests, blocks, replies, likes, reposts, reports, notifications, and creator analytics backed by Neon; OpenAI text checks run before publication.
- Neon-backed job outbox and a Render worker for quarantined uploads and FFmpeg Fast Start video processing with `ffprobe` verification.
- OpenAI Moderation on server submitted text posts, with held cases for flags or service failures; restricted child-safety material is rejected before provider calls.

## Boundaries

Public accounts and social content are stored in Neon and are not restored from browser storage. Text posts, reply text, and repost comments remain unpublished until OpenAI Moderation returns a clear result. Media uploads stay held in private quarantine until Google Content Safety and CSAI Match are approved and connected and public media delivery is completed; missing detector results never count as a pass. Paid promotion stays unavailable until a billing provider and campaign delivery are configured. Personalized ranking remains a client-side calculation over server-supplied content and the signed-in viewer's saved preferences and activity.

## Repository layout

- `src/`: public React client and admin client under `src/admin/`.
- `server.mjs`: Node server and host/API routing.
- `server/admin-auth.mjs`, `server/admin-api.mjs`: admin identity, role enforcement, and API.
- `server/public-auth.mjs`, `server/public-posts.mjs`, `server/public-reports.mjs`, `server/public-media.mjs`: public account, post, report, and upload APIs.
- `server/storage.mjs`, `server/detectors.mjs`, `server/media/`: Cloudflare R2, OpenAI Moderation adapter, and FFmpeg processing.
- `server/migrations/`, `scripts/`: Neon schema, migration command, and background worker.
