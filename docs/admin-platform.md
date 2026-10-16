# Rebur platform and admin deployment

## Hosts and services

Configure `www.rebur.co` and `admin.rebur.co` as custom domains for the Render Node web service. The Node process serves the public app and selects the admin app by the request host; `/admin` on the public host redirects to `https://admin.rebur.co/`. APIs also enforce the expected host.

## Render environment variable names

Enter these names exactly in the Render service Environment tab. The web service needs `PUBLIC_APP_ORIGIN`, `ADMIN_ORIGIN`, `DATABASE_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `ADMIN_OIDC_ISSUER`, `ADMIN_OIDC_CLIENT_ID`, `ADMIN_OIDC_CLIENT_SECRET`, `ADMIN_SESSION_SIGNING_KEY`, `R2_ENDPOINT_URL`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_QUARANTINE_BUCKET`, `R2_APPROVED_BUCKET`, `OPENAI_API_KEY`, and `OPENAI_MODERATION_MODEL`. Set the two origins to `https://www.rebur.co` and `https://admin.rebur.co`. With the current single R2 bucket, both bucket values are `rebur-media`.

Set the same `DATABASE_URL` and R2 variables on the Render Background Worker. Set `FFMPEG_PATH=ffmpeg` and `FFPROBE_PATH=ffprobe` there if the Docker image defaults are overridden. Use `DATABASE_MIGRATION_URL` only for the migration command/service; do not keep the DDL credential in the web or worker runtime environment. Leave `GOOGLE_CONTENT_SAFETY_CREDENTIALS` and `CSAI_MATCH_ENDPOINT` unset until Google approval and the service contract/credentials are available. Never create `VITE_*` copies of server secrets.

Use the repository Dockerfile for the Render web service and worker. It pins Node 22.22, installs FFmpeg/FFprobe, installs dependencies, and creates the client build.

- Web service Docker command: `npm start` (the Dockerfile default)
- Health check path: `/api/health`

Create a separate Render Background Worker from the same repository for media jobs:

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
| `ADMIN_OIDC_ISSUER` | Exact issuer URL advertised by the OIDC discovery document |
| `ADMIN_OIDC_CLIENT_ID`, `ADMIN_OIDC_CLIENT_SECRET` | Confidential OIDC web client credentials |
| `ADMIN_OIDC_CLIENT_AUTH_METHOD` | `basic` by default, or `post` if required by the provider |
| `ADMIN_OIDC_MFA_ACR` | Required ACR claim value when the provider uses ACR for strong authentication |
| `ADMIN_EMAIL_DOMAIN` | Verified OIDC emails at this domain automatically receive the administrator role; defaults to `rebur.co` |
| `ADMIN_SESSION_SIGNING_KEY` | Random secret with at least 32 bytes |
| `RESEND_API_KEY` | Resend API key for transactional account messages |
| `EMAIL_FROM` | Verified Resend sender, such as `Rebur <accounts@rebur.co>` |
| `SUPPORT_EMAIL` | Monitored support contact used in automated-email notices and replies |
| `EMAIL_CODE_SECRET` | Optional 32-byte-plus secret for email two-step codes; defaults to the Resend API key if unset |
| `RESEND_INBOUND_WEBHOOK_SECRET` | Resend webhook signing secret for replies sent to the automated sender address |
| `R2_ENDPOINT_URL` | `https://df2d9b54a0a92fe5f19d4c1b41117de3.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | R2 API token credentials scoped to required bucket operations |
| `R2_QUARANTINE_BUCKET` | Private upload/quarantine bucket |
| `R2_APPROVED_BUCKET` | Private approved media bucket |
| `OPENAI_API_KEY` | Server-only key for the OpenAI Moderations endpoint |
| `OPENAI_MODERATION_MODEL` | Defaults to `omni-moderation-latest` |
| `GOOGLE_CONTENT_SAFETY_CREDENTIALS`, `CSAI_MATCH_ENDPOINT` | Leave unset until approval, supported contracts, and approved procedures are established |
| `FFMPEG_PATH`, `FFPROBE_PATH` | Worker executable paths |
| `UPLOAD_MAX_BYTES` | Per-file upload size limit; defaults to 100 MiB |
| `SAFETY_FAIL_CLOSED` | Keep `true` in production |

If using the supplied single R2 bucket `rebur-media`, set both `R2_QUARANTINE_BUCKET` and `R2_APPROVED_BUCKET` to that bucket. Keys use distinct `quarantine/` and `approved/` prefixes. Keep the bucket private and use lifecycle rules to expire abandoned quarantine uploads. A split-bucket setup is also supported.

For direct browser uploads with the presigned URL, configure the bucket CORS rule to allow origin `https://www.rebur.co`, method `PUT`, and header `Content-Type`. Expose `ETag` only if the client needs it. Do not enable public bucket access; approved delivery needs a separately designed CDN/signing path.

The account must use a verified sender domain in Resend. Rebur Admin provisions any verified OIDC identity ending in the configured `ADMIN_EMAIL_DOMAIN` (default `rebur.co`) as an administrator. Strong authentication remains required, and the account must be active in the admin principal registry. Add the exact OIDC callback `https://admin.rebur.co/api/admin/auth/callback` to the provider’s allowed redirect URIs. The OIDC provider must return a verified email and a strong-authentication claim (`amr` with an MFA method or the configured `acr`). Company-domain matching does not bypass those checks. To offboard a company administrator, set their `admin_principals.active` flag to false and revoke their sessions; inactive principals cannot sign in.

## Neon setup

`npm start` runs `npm run migrate` before starting the web server, which supports Render plans without a Pre-Deploy Command. Set `DATABASE_MIGRATION_URL` to a direct Neon connection on the web service; the migration runner takes an advisory lock and applies checked-in SQL in a transaction, skipping versions already applied. For a paid Pre-Deploy Command or a separate migration job, run `npm run migrate` there and keep the DDL connection out of the web and worker environments. Prefer a separate runtime database role for `DATABASE_URL`, with only the table/sequence access required by the API and worker. Audit records are append-only.

Provision the initial OIDC subject using a reviewed Neon console operation after checking the issuer and immutable subject value:

```sql
INSERT INTO admin_principals(subject, email)
VALUES ('https://issuer.example|immutable-oidc-sub', 'admin@rebur.co');

INSERT INTO admin_role_grants(subject, role, granted_by)
VALUES ('https://issuer.example|immutable-oidc-sub', 'admin', 'bootstrap');
```

Grant only the roles needed: `moderator`, `restricted_reviewer`, `enforcement`, `auditor`, or `admin`. The admin UI can subsequently grant or revoke roles with an audited reason; the last active administrator grant cannot be revoked through that interface.

## Implemented server flows

- Admin OIDC authorization-code login uses PKCE S256, state, nonce, verified claims, a same-site HTTP-only cookie, hashed server-side sessions, and Neon role grants.
- Public email/password signup, login, logout, email verification, verification resend, and password reset are backed by Neon. New accounts must accept the recorded Terms version. Verification links establish the first session automatically. Optional email two-step sign-in uses one-time six-digit codes with expiry, attempt limits, and a server-enforced 60-second resend interval.
- Automated account emails identify themselves as unmonitored and direct replies to the support address. For actual reply auto-responses, configure Resend inbound receiving for the sender domain and an `email.received` webhook at `https://www.rebur.co/api/email/inbound`; store the webhook signing secret as `RESEND_INBOUND_WEBHOOK_SECRET`. Duplicate webhook events are ignored.
- Signed-in users can submit reports. Reports are grouped by target/category and sent to the Neon moderation queue with an audit event. Replies and post/reply likes use Neon; reply text remains held until OpenAI Moderation completes.
- Authenticated users can reserve a private R2 upload and complete it after the server verifies the object size and content type. Upload requests create a held moderation case and required detector records.
- The Render media worker claims outbox jobs with row locking and verifies upload sizes. Videos are remuxed with `-movflags +faststart`; incompatible streams fall back to H.264/AAC, and `ffprobe` plus MP4 atom parsing verifies `moov` precedes `mdat`. Derivatives remain private in quarantine.
- Admin APIs provide queue, case decisions, reports, account enforcement, appeals, role grants, restricted case metadata, audit events, service health, and short-lived non-restricted media previews. Approval checks server-side that every required detector has completed.
- OpenAI Moderation runs on server submitted text posts before public release. Clear results publish; flagged, failed, or unavailable results remain held for reviewer action. Restricted child-safety material is rejected before contacting that provider.

## Required boundaries before public launch

Google Content Safety and CSAI Match have no approved credentials/contracts in this repository. Their missing results stay unresolved. Upload cases remain unpublished until every required detector result exists. Media preprocessing does not count as a safety approval. The upload pipeline currently does not publish public media or deliver the processed derivative to the public feed.

The public platform stores verified profiles, privacy and audience settings, follows, private-account follow requests, blocks, text posts, replies, likes, reports, and profile discovery in Neon. Account preferences, saved posts, dislikes, repost records, recommendation activity, and notification state are stored in the account-scoped `public_account_state` table. The public client does not restore or save account data in browser storage. Media uploads remain unpublished until approved detector workflows and public media delivery are connected.

The Child Safety Center supports restricted case registration by existing content ID, assigned workflow/deadline metadata, evidence-preservation state tracking, pending Google/CSAI detector records, restricted queue access auditing, and status transitions. No detector results are simulated. Cases stay held and cannot resolve until required checks and preservation are complete. Google approval, the supported reporting workflow, applicable jurisdiction and deadlines, evidence-retention policy, and authorized reporting procedures are still required before external reporting or evidence handling is operational. The interface accepts identifiers and metadata only; do not enter, upload, or circulate sensitive material.

Neon, R2, OIDC, Resend, custom-domain DNS, and Render services require account-side configuration and credentials. Health reports configuration/connectivity but cannot provision those services. See `.env.example` for the complete variable list.
