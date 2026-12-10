# Rebur platform and admin deployment

## Hosts and services

Configure `www.rebur.net` and `admin.rebur.co` as custom domains for the Render Node web service. The Node process serves the public app and selects the admin app by the request host. `/admin` on the public host is not an admin alias; the admin app is available on its configured host only. APIs also enforce the expected host.

## Render environment variable names

Enter these names exactly in the Render service Environment tab. The web service needs `PUBLIC_APP_ORIGIN`, `ADMIN_ORIGIN`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `DATABASE_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `ADMIN_EMAIL_DOMAIN`, `R2_ENDPOINT_URL`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_QUARANTINE_BUCKET`, `R2_APPROVED_BUCKET`, `R2_EVIDENCE_BUCKET`, `R2_EVIDENCE_RETENTION_CONFIRMED`, `R2_EVIDENCE_RETENTION_DAYS`, `OPENAI_API_KEY`, and `OPENAI_MODERATION_MODEL`. Set the two origins to `https://www.rebur.net` and `https://admin.rebur.co`. Configure the Cloudflare Turnstile widget to allow `www.rebur.net`, `admin.rebur.co`, `localhost`, and `127.0.0.1`; set the site and secret keys here. Keep localhost domains out of production backend origins. Set quarantine and approved bucket variables to `rebur-media` for the current bucket. Create a separate private evidence bucket and configure the lock rule described in [the restricted workflow guide](child-safety-workflow.md).

The web service starts the media worker after database migrations. If you prefer a separate Render Background Worker, set `MEDIA_WORKER_MODE=external` on the web service and set the same `DATABASE_URL` and R2 variables on the worker. Set `FFMPEG_PATH=ffmpeg` and `FFPROBE_PATH=ffprobe` if the Docker image defaults are overridden. Use `DATABASE_MIGRATION_URL` only for the migration command/service; do not keep the DDL credential in the worker runtime environment. Never create `VITE_*` copies of server secrets. Restricted cases use the dedicated manual review and preservation workflow; no external automated safety integration is active.

Use the repository Dockerfile for the Render web service and worker. It pins Node 22.22, installs FFmpeg/FFprobe, installs dependencies, and creates the client build.

- Web service Docker command: `npm start` (the Dockerfile default)
- Health check path: `/api/health`

Optional separate Render Background Worker (only when `MEDIA_WORKER_MODE=external`):

- Worker Docker command: `npm run media-worker`

The worker polls Neon’s job outbox. Configure identical Neon and R2 environment variables on each service. `ffmpeg` and `ffprobe` are installed in the image; set `FFMPEG_PATH` and `FFPROBE_PATH` only if you customize it. Image uploads are re-encoded before moderation or serving to remove embedded metadata; the build verifies the `mjpeg`, `apng`, `libwebp_anim`, and `libaom-av1` encoders. If conversion or validation fails, the upload remains unapproved. Original uploads remain private in quarantine for moderation and evidence handling.

## Environment variables

Set secrets in Render’s environment manager. Do not place populated secrets in the repository, browser bundle, or chat.

| Variable | Purpose |
| --- | --- |
| `PUBLIC_APP_ORIGIN` | `https://www.rebur.net` |
| `ADMIN_ORIGIN` | `https://admin.rebur.co` |
| `TURNSTILE_SITE_KEY` | Public Turnstile site key for `www.rebur.net` and `admin.rebur.co` |
| `TURNSTILE_SECRET_KEY` | Server-only Turnstile secret key; production auth and public search fail closed if Turnstile is not configured |
| `DATABASE_URL` | Neon pooled connection for runtime and worker |
| `DATABASE_MIGRATION_URL` | Neon direct connection used by the startup migration runner; keep the migration identity limited to this purpose |
| `ADMIN_EMAIL_DOMAIN` | Allowed email suffix for automatic administrator access; defaults to `rebur.co` |
| `RESEND_API_KEY` | Resend API key for transactional account messages |
| `EMAIL_FROM` | Verified no-reply Resend sender, such as `Rebur <no-reply@mail.rebur.co>` |
| In-app help | `/help` for FAQs and account, privacy, safety, and legal requests; responses appear in the app |
| `EMAIL_CODE_SECRET` | Optional 32-byte-plus secret for email two-step codes; defaults to the Resend API key if unset |
| `RESEND_INBOUND_WEBHOOK_SECRET` | Resend webhook signing secret for replies sent to the automated sender address |
| `R2_ENDPOINT_URL` | `https://df2d9b54a0a92fe5f19d4c1b41117de3.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | R2 API token credentials scoped to required bucket operations |
| `R2_QUARANTINE_BUCKET` | Private upload/quarantine bucket |
| `R2_APPROVED_BUCKET` | Private approved media bucket |
| `R2_EVIDENCE_BUCKET` | Separate private bucket with a Cloudflare R2 bucket lock on the `cases/` prefix; see [restricted workflow setup](child-safety-workflow.md) |
| `R2_EVIDENCE_RETENTION_CONFIRMED` | Set to `true` only after verifying the evidence bucket lock rule in Cloudflare |
| `R2_EVIDENCE_RETENTION_DAYS` | Exact retention days configured on the `cases/` bucket-lock rule (minimum 400) |
| `OPENAI_API_KEY` | Server-only key for the OpenAI Moderations endpoint |
| `OPENAI_MODERATION_MODEL` | Defaults to `omni-moderation-latest` |
| `FFMPEG_PATH`, `FFPROBE_PATH` | Worker executable paths |
| `UPLOAD_MAX_BYTES` | Per-image upload size limit; defaults to 100 MiB |
| `UPLOAD_MAX_VIDEO_BYTES` | Per-video upload size limit; defaults to 1 GB (1,000,000,000 bytes) |
| `MEDIA_WORKER_MODE` | Leave unset to run the worker within the web service; use `external` with a separate Render Background Worker |
| `SAFETY_FAIL_CLOSED` | Keep `true` in production |

For public media, set `R2_QUARANTINE_BUCKET` and `R2_APPROVED_BUCKET` to `rebur-media`; these use separate key prefixes. Keep that bucket private and use lifecycle rules to expire abandoned quarantine uploads. Restricted evidence must use a separate private bucket with a `cases/` bucket-lock rule.

For direct browser uploads with the presigned URL, configure the bucket CORS rule to allow origin `https://www.rebur.net`, method `PUT`, and header `Content-Type`. Expose `ETag` only if the client needs it. Keep the bucket private. Approved media is delivered through a short lived signed URL after the API checks post visibility and approved media state.

Admin sign-in uses an existing verified Rebur email/password account. The address must end in the configured `ADMIN_EMAIL_DOMAIN` (default `rebur.co`), and every admin sign-in requires a six-digit email code sent through Resend. The server provisions the administrator role after code verification. To offboard an administrator, set their `admin_principals.active` flag to false and revoke their sessions; inactive principals cannot sign in.

## Neon setup

The web server runs `npm run migrate` before accepting requests, which supports Render plans without a Pre-Deploy Command. Set `DATABASE_MIGRATION_URL` to a direct Neon connection on the web service; the migration runner takes an advisory lock and applies checked-in SQL in a transaction, skipping versions already applied. For a paid Pre-Deploy Command or a separate migration job, run `npm run migrate` there and keep the DDL connection out of the web and worker environments. Prefer a separate runtime database role for `DATABASE_URL`, with only the table/sequence access required by the API and worker. Audit records are append-only.

Grant only the roles needed: `moderator`, `restricted_reviewer`, `enforcement`, `auditor`, or `admin`. The admin UI can subsequently grant or revoke roles with an audited reason; the last active administrator grant cannot be revoked through that interface.

## Implemented server flows

- Admin sign-in checks a verified Rebur account password, requires a single-use email code with a 60-second resend interval, checks the company email suffix, and issues an eight-hour HTTP-only session backed by Neon role grants.
- Public email/password signup, username-or-email login, logout, email verification, verification resend, and password reset are backed by Neon. New accounts must accept the recorded Terms version. Verification links establish the first session automatically. Optional email two-step sign-in uses one-time six-digit codes with expiry, attempt limits, and a server-enforced 60-second resend interval.
- `/terms`, `/privacy`, and `/guidelines` are public legal pages. `/help` combines FAQs with guest or signed-in requests and is not indexed because it can show private conversations. `/sitemaps.xml` lists the homepage and public legal pages only; user profiles and posts are not listed.
- `/settings` is available only to signed-in accounts. Guests are sent to the homepage with the sign-in dialog.
- Former long legal and support URLs are retired without aliases; use `/terms`, `/privacy`, `/guidelines`, and `/help`.
- Cloudflare Turnstile is server-verified for public search, signup/login, account recovery and verification resends, and administrator sign-in. Production requests fail closed if the Turnstile keys are absent or validation is unavailable; configure the widget for both public and admin hostnames.
- Automated account emails use the configured no-reply sender and link directly to `/help`. There is no support or legal email inbox. For actual reply auto-responses, configure Resend inbound receiving for the sender domain and an `email.received` webhook at `https://www.rebur.net/api/email/inbound`; store the webhook signing secret as `RESEND_INBOUND_WEBHOOK_SECRET`. Duplicate webhook events are ignored. Its auto-response directs senders back to help.
- Signed-in users can submit reports. Reports are grouped by target/category and sent to the Neon moderation queue with an audit event. Replies and post/reply likes use Neon; reply text remains held until OpenAI Moderation completes.
- Public post attachments upload to private R2 quarantine. After processing, posts can be visible while awaiting manual review. The queue presents one review item for each complete post, with its text and all images/videos in their original order. Unposted attachments do not appear as separate review items, and attached-media decisions must use the whole-post action.
- Posts accept at most five media attachments, including no more than one video. The default per-video upload cap is 1 GB (1,000,000,000 bytes) (configurable with `UPLOAD_MAX_VIDEO_BYTES`), and video duration is capped at 30 minutes. Image uploads default to 100 MiB (`UPLOAD_MAX_BYTES`).
- The media worker verifies upload size and duration and processes videos for browser playback. Videos over 30 minutes or with unverifiable duration are rejected without repeated retries. Automated text/image results remain available to reviewers; flagged or unavailable checks hold the complete post. Cleared text and images can publish while review stays open; videos require human review because there is no automated video-content check. Restricted material stays private. Profile photos continue through their existing review flow. Set `POST_CONTENT_BEFORE_REVIEW=false` and `POST_MEDIA_BEFORE_REVIEW=false` to restore the previous publication gates for new submissions.
- Moderators can approve, escalate, or remove visible media posts from the queue. Media delivery uses short-lived links and respects post visibility, private profiles, and blocks. Removing a post disables media access and records the decision.
- In-app support accepts guest requests without account access. Valid intimate-image notices lead the inbox with an internal 48-hour deadline; validated removals disable complete affected posts and known identical media copies, revoke serving copies, and block matching file hashes. Storage failures leave the request open for retry. Human coverage of the inbox is required.
- Admin APIs provide queue, case decisions, reports, account enforcement, appeals, role grants, restricted case metadata, audit events, service health, and short-lived non-restricted media previews. Approval and publication gates are enforced on the server.
- OpenAI Moderation runs on submitted post text as a review signal. Post review remains open after an automated result; an authorized moderator makes the final whole-post decision. Restricted child-safety material is rejected before contacting that provider.

## Required boundaries before public launch

Processed videos remain private until whole-post human review. Public-interest exceptions are administrator-only and search-only; a new edit restores the publication hold. Restricted child-safety cases remain private and require an authorized human reporting decision and applicable evidence-preservation step. No automated result substitutes for those manual controls.

The public platform stores verified profiles, privacy and audience settings, follows, private-account follow requests, blocks, text posts, replies, likes, reports, reposts, notifications, and profile discovery in Neon. Account preferences, saved posts, dislikes, and recommendation activity are stored in the account-scoped `public_account_state` table; view/click activity is also recorded in the aggregate engagement table for server analytics. The public client does not restore account data from browser storage.

The Child Safety Center supports restricted case registration, reviewer reporting assessment, manual recording of a completed CyberTipline report and its non-media submission fields, source SHA-256 verification, and copying the report record, original media, and available post context into the separate locked evidence bucket with an audited manifest. After verified preservation, the temporary report fields are cleared from the case row. The reporting API is not connected: NCMEC must issue credentials and Rebur must approve its reporting profile and procedures. Evidence copying fails closed unless the separate bucket and lock rule are configured and the `R2_EVIDENCE_RETENTION_*` variables attest to the verified settings. See [the restricted workflow guide](child-safety-workflow.md) for evidence scope, the one-year preservation clock, reporting steps, and the current integration boundary. Restricted cases can be closed only after an authorized human records the reporting decision and completes the applicable preservation step. The restricted case interface accepts report metadata but provides no restricted-media preview or upload; do not enter depictions or credentials, or circulate suspected material.

Neon, R2, Resend, custom-domain DNS, and Render services require account-side configuration and credentials. Health reports configuration/connectivity but cannot provision those services. See `.env.example` for the complete variable list.

## In-app support

`/help` combines FAQs with support, privacy, account-access, and legal requests, including while signed out. Signed-in requests are account-scoped. Guest requests use a random HttpOnly, SameSite=Lax cookie; only its hash is stored, and guest access stays in that browser. Clearing cookies removes access to guest conversations. No support email address is advertised or required.

Requests and messages are stored in `support_tickets` and `support_messages`. Only administrators can read and respond through Admin → Support inbox. Responses stay inside the app; guest requests are labeled as guests and do not establish verified account ownership. Creation and replies are rate-limited; changes are audited without logging message bodies. Local-mode support requests stay in the sandbox browser data and never contact the API.
