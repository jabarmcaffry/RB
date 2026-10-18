# Rebur platform and admin deployment

## Hosts and services

Configure `www.rebur.co` and `admin.rebur.co` as custom domains for the Render Node web service. The Node process serves the public app and selects the admin app by the request host; `/admin` on the public host redirects to `https://admin.rebur.co/`. APIs also enforce the expected host.

## Render environment variable names

Enter these names exactly in the Render service Environment tab. The web service needs `PUBLIC_APP_ORIGIN`, `ADMIN_ORIGIN`, `DATABASE_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `ADMIN_EMAIL_DOMAIN`, `R2_ENDPOINT_URL`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_QUARANTINE_BUCKET`, `R2_APPROVED_BUCKET`, `R2_EVIDENCE_BUCKET`, `R2_EVIDENCE_RETENTION_CONFIRMED`, `R2_EVIDENCE_RETENTION_DAYS`, `OPENAI_API_KEY`, and `OPENAI_MODERATION_MODEL`. Set the two origins to `https://www.rebur.co` and `https://admin.rebur.co`. Set quarantine and approved bucket variables to `rebur-media` for the current bucket. Create a separate private evidence bucket and configure the lock rule described in [the restricted workflow guide](child-safety-workflow.md).

The web service starts the media worker after database migrations. If you prefer a separate Render Background Worker, set `MEDIA_WORKER_MODE=external` on the web service and set the same `DATABASE_URL` and R2 variables on the worker. Set `FFMPEG_PATH=ffmpeg` and `FFPROBE_PATH=ffprobe` if the Docker image defaults are overridden. Use `DATABASE_MIGRATION_URL` only for the migration command/service; do not keep the DDL credential in the worker runtime environment. Leave `GOOGLE_CONTENT_SAFETY_CREDENTIALS` and `CSAI_MATCH_ENDPOINT` unset until Google approval and the service contract/credentials are available. Never create `VITE_*` copies of server secrets.

Use the repository Dockerfile for the Render web service and worker. It pins Node 22.22, installs FFmpeg/FFprobe, installs dependencies, and creates the client build.

- Web service Docker command: `npm start` (the Dockerfile default)
- Health check path: `/api/health`

Optional separate Render Background Worker (only when `MEDIA_WORKER_MODE=external`):

- Worker Docker command: `npm run media-worker`

The worker polls Neon’s job outbox. Configure identical Neon and R2 environment variables on each service. `ffmpeg` and `ffprobe` are installed in the image; set `FFMPEG_PATH` and `FFPROBE_PATH` only if you customize it.

## Environment variables

Set secrets in Render’s environment manager. Do not place populated secrets in the repository, browser bundle, or chat.

| Variable | Purpose |
| --- | --- |
| `PUBLIC_APP_ORIGIN` | `https://www.rebur.co` |
| `ADMIN_ORIGIN` | `https://admin.rebur.co` |
| `DATABASE_URL` | Neon pooled connection for runtime and worker |
| `DATABASE_MIGRATION_URL` | Neon direct connection used by the startup migration runner; keep the migration identity limited to this purpose |
| `ADMIN_EMAIL_DOMAIN` | Allowed email suffix for automatic administrator access; defaults to `rebur.co` |
| `RESEND_API_KEY` | Resend API key for transactional account messages |
| `EMAIL_FROM` | Verified Resend sender, such as `Rebur <accounts@rebur.co>` |
| `SUPPORT_EMAIL` | Monitored support contact used in automated-email notices and replies |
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
| `GOOGLE_CONTENT_SAFETY_CREDENTIALS`, `CSAI_MATCH_ENDPOINT` | Leave unset until approval, supported contracts, and approved procedures are established |
| `FFMPEG_PATH`, `FFPROBE_PATH` | Worker executable paths |
| `UPLOAD_MAX_BYTES` | Per-file upload size limit; defaults to 100 MiB |
| `MEDIA_WORKER_MODE` | Leave unset to run the worker within the web service; use `external` with a separate Render Background Worker |
| `SAFETY_FAIL_CLOSED` | Keep `true` in production |

For public media, set `R2_QUARANTINE_BUCKET` and `R2_APPROVED_BUCKET` to `rebur-media`; these use separate key prefixes. Keep that bucket private and use lifecycle rules to expire abandoned quarantine uploads. Restricted evidence must use a separate private bucket with a `cases/` bucket-lock rule.

For direct browser uploads with the presigned URL, configure the bucket CORS rule to allow origin `https://www.rebur.co`, method `PUT`, and header `Content-Type`. Expose `ETag` only if the client needs it. Keep the bucket private. Approved media is delivered through a short lived signed URL after the API checks post visibility and approved media state.

Admin sign-in uses an existing verified Rebur email/password account. The address must end in the configured `ADMIN_EMAIL_DOMAIN` (default `rebur.co`), and every admin sign-in requires a six-digit email code sent through Resend. The server provisions the administrator role after code verification. To offboard an administrator, set their `admin_principals.active` flag to false and revoke their sessions; inactive principals cannot sign in.

## Neon setup

The web server runs `npm run migrate` before accepting requests, which supports Render plans without a Pre-Deploy Command. Set `DATABASE_MIGRATION_URL` to a direct Neon connection on the web service; the migration runner takes an advisory lock and applies checked-in SQL in a transaction, skipping versions already applied. For a paid Pre-Deploy Command or a separate migration job, run `npm run migrate` there and keep the DDL connection out of the web and worker environments. Prefer a separate runtime database role for `DATABASE_URL`, with only the table/sequence access required by the API and worker. Audit records are append-only.

Grant only the roles needed: `moderator`, `restricted_reviewer`, `enforcement`, `auditor`, or `admin`. The admin UI can subsequently grant or revoke roles with an audited reason; the last active administrator grant cannot be revoked through that interface.

## Implemented server flows

- Admin sign-in checks a verified Rebur account password, requires a single-use email code with a 60-second resend interval, checks the company email suffix, and issues an eight-hour HTTP-only session backed by Neon role grants.
- Public email/password signup, login, logout, email verification, verification resend, and password reset are backed by Neon. New accounts must accept the recorded Terms version. Verification links establish the first session automatically. Optional email two-step sign-in uses one-time six-digit codes with expiry, attempt limits, and a server-enforced 60-second resend interval.
- Automated account emails identify themselves as unmonitored and direct replies to the support address. For actual reply auto-responses, configure Resend inbound receiving for the sender domain and an `email.received` webhook at `https://www.rebur.co/api/email/inbound`; store the webhook signing secret as `RESEND_INBOUND_WEBHOOK_SECRET`. Duplicate webhook events are ignored.
- Signed-in users can submit reports. Reports are grouped by target/category and sent to the Neon moderation queue with an audit event. Replies and post/reply likes use Neon; reply text remains held until OpenAI Moderation completes.
- Authenticated users can upload photos and videos directly to private R2 quarantine, then submit them as unpublished posts. Each upload gets an individual moderation case; the post stays unpublished until its text check and every attached media decision is complete.
- The Render media worker claims outbox jobs with row locking and verifies upload sizes. Images remain in private quarantine without an OpenAI image request until a moderator approves the initial human review. Videos are remuxed with `-movflags +faststart`; incompatible streams fall back to H.264/AAC, and `ffprobe` plus MP4 atom parsing verifies `moov` precedes `mdat`. Processed videos remain private for moderator review.
- Moderators can inspect held media and approve or reject it while Google is pending; the audit record identifies the manual substitution. A moderator's initial image approval starts OpenAI Moderation. Images flagged by OpenAI remain unpublished for another human decision; the no-nudity policy blocks publication of images flagged in the sexual categories. Video review is a human decision while Google is pending.
- Approved media is copied into the approved key prefix but remains in the private bucket. The post is published only when its text review has cleared and all attached media are approved. Media read endpoints enforce published-post visibility, including private-account follows and blocks. Moderators can search published posts and remove any post with a required reason; removal hides it immediately, disables its media, and writes an audit record.
- Admin APIs provide queue, case decisions, reports, account enforcement, appeals, role grants, restricted case metadata, audit events, service health, and short-lived non-restricted media previews. Approval and publication gates are enforced on the server.
- OpenAI Moderation runs on server submitted text posts before public release. Clear results publish; flagged, failed, or unavailable results remain held for reviewer action. Restricted child-safety material is rejected before contacting that provider.

## Required boundaries before public launch

Google Content Safety and CSAI Match have no approved credentials/contracts in this repository. Their results are never simulated. For images, the first human review happens before OpenAI receives the image; moderator approval starts OpenAI Moderation, and flagged images remain held for review. Videos receive manual review while Google remains unavailable. Restricted child-safety cases stay held until the required providers and preservation workflow are available. Media preprocessing alone never counts as approval.

The public platform stores verified profiles, privacy and audience settings, follows, private-account follow requests, blocks, text posts, replies, likes, reports, reposts, notifications, and profile discovery in Neon. Account preferences, saved posts, dislikes, and recommendation activity are stored in the account-scoped `public_account_state` table; view/click activity is also recorded in the aggregate engagement table for server analytics. The public client does not restore account data from browser storage. Media remains unpublished until its text and upload-processing checks pass and a moderator approves it; images are sent to OpenAI only after that initial human approval. Google and CSAI stay unavailable until their integrations are approved.

The Child Safety Center supports restricted case registration, reviewer reporting assessment, manual recording of a completed CyberTipline report and its non-media submission fields, source SHA-256 verification, and copying the report record, original media, and available post context into the separate locked evidence bucket with an audited manifest. After verified preservation, the temporary report fields are cleared from the case row. The reporting API is not connected: NCMEC must issue credentials and Rebur must approve its reporting profile and procedures. Evidence copying fails closed unless the separate bucket and lock rule are configured and the `R2_EVIDENCE_RETENTION_*` variables attest to the verified settings. See [the restricted workflow guide](child-safety-workflow.md) for evidence scope, the one-year preservation clock, reporting steps, and the current integration boundary. Google/CSAI results remain explicitly pending, but a restricted case can be closed after an authorized human records the reporting decision and completes the applicable preservation step; this does not convert an unavailable detector into a passing result. No detector results are simulated. The restricted case interface accepts report metadata but provides no restricted-media preview or upload; do not enter depictions or credentials, or circulate suspected material.

Neon, R2, Resend, custom-domain DNS, and Render services require account-side configuration and credentials. Health reports configuration/connectivity but cannot provision those services. See `.env.example` for the complete variable list.
