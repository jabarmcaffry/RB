# Restricted child safety workflow

This workflow is for trained, specifically authorized reviewers. It records case metadata and preserves source media in a private R2 bucket after a completed CyberTipline submission. It is not a legal determination tool. Detection flags are review signals, not findings, and the case screen does not preview or download suspected material.

## Handling sequence

1. Keep the post unpublished or remove it from public access. A pending report or detector result never publishes media.
2. Restrict the case to `restricted_reviewer` or `admin`. Record the platform case, source account/content identifiers, received time, media type/size, and the worker-verified SHA-256 when available. Only collect additional information that is relevant and reasonably available under the approved process.
3. Review the signal with the minimum necessary exposure. Escalate immediate danger and uncertain reporting decisions through the designated internal escalation path. Do not contact the account owner about a suspected report or download, copy, or circulate suspected material outside approved systems.
4. Assess whether the facts indicate a report under the current provider obligations. A detector flag alone is not proof. Record the reviewer, decision time, and rationale. The statute says to report as soon as reasonably possible after actual knowledge of covered facts; it does not define a fixed number of hours. Do not use an internally entered follow-up target as a statutory deadline.
5. Submit through Rebur's approved CyberTipline provider API workflow when NCMEC has issued credentials, or use the approved NCMEC provider web workflow. Record the NCMEC ID only after a report is finished/accepted. The production API uses HTTPS at `https://report.cybertip.org/ispws`; NCMEC must issue credentials. The documented API flow is `submit`, optional `upload` and `fileinfo`, then `finish`. Rebur does not currently submit reports automatically.
6. Record the report’s actual completed-submission time in UTC. Then promptly use **Preserve and verify evidence**. The server copies original uploaded media from quarantine into `R2_EVIDENCE_BUCKET/cases/<case-id>/<media-id>/<sha256>` and text-post context into a JSON object under the same case prefix. It checks source size and SHA-256, writes the digest as object metadata, reads object metadata back, and records an append-only audit event plus a restricted manifest. The case screen never returns the object key as a downloadable URL. The app checks that the configured bucket-lock duration covers the full year from the recorded submission time. With a 400-day lock, copies are accepted only while at least 365 days plus elapsed report age fit within the lock; for older reports, increase the lock and set the matching `R2_EVIDENCE_RETENTION_DAYS` value before proceeding.
7. Keep the case open if the source copy, integrity check, retention setup, or reporting workflow fails. Escalate the error. A restricted admin marks “preservation not required” only after recording that the reporting assessment found no report indicated; normal internal holds may still apply.

## R2 setup required before preservation can run

Create a **separate private R2 bucket** for restricted evidence. Set Render environment variable `R2_EVIDENCE_BUCKET` to that bucket name. In Cloudflare R2 bucket settings, add a bucket-lock rule scoped to prefix `cases/` with retention of at least 400 days. Do not add public access or an expiration lifecycle rule to that prefix. Check the rule in Cloudflare, then set `R2_EVIDENCE_RETENTION_DAYS=400` and `R2_EVIDENCE_RETENTION_CONFIRMED=true` in Render. If using a longer bucket-lock rule, set the exact configured day count. These values are operator attestations; the app cannot read or verify the Cloudflare bucket-lock configuration through the configured S3 credentials. The 400-day lock gives operational margin beyond the statutory one-year period; extensions and release still require the applicable legal/security process. Keep the bucket private and limit its credential to the backend service. Never use the public media bucket as the evidence bucket.

If the evidence bucket or retention flag is missing, the health panel reports R2 unhealthy and the preservation action fails closed. No case may be marked preserved by merely entering a text reference.

## Recordkeeping and access

The restricted manifest and audit history record the platform case/media ID, original file SHA-256, content type and byte count, server receipt time where captured, copy verification time, restricted bucket/object reference, reviewer subject, report ID/method/time, preservation-through date, action reason, and status changes. Keep time values in UTC. Add upload event IP, original filename, related account identifiers, or other event context only where the platform already lawfully collects them and the approved reporting process needs them. Do not add guessed values. Keep service access logs and evidence access narrowly scoped; audit who viewed or changed restricted case metadata.

18 U.S.C. § 2258A(h) provides for preserving report contents for one year after submission, requires reasonably accessible commingled/context files to be preserved, and requires a secure location with access limited to what is necessary. The law also allows longer preservation in specified circumstances. The application currently records one year from the submitted-report timestamp and uses an R2 copy plus a bucket lock; counsel/security still need to define lawful release, legal holds, and any retention extension before operating this for real reports.

## Current integration boundary

Google Content Safety and CSAI adapters remain disconnected pending approval/credentials. The CyberTipline API also needs provider-issued credentials and a validated Rebur reporting profile; no secrets or fake submissions are used in this build. The admin workflow records a completed manual submission and its reference. NCMEC's current API schema and production/test endpoints are authoritative; follow its latest XSD and requirements before building an automated submitter.

## Primary references

- [18 U.S.C. § 2258A](https://uscode.house.gov/us/usc/119-118/t18/s2258A/)
- [NCMEC CyberTipline Reporting API documentation](https://report.cybertip.org/ispws/documentation/index.html)
- [NCMEC CyberTipline FAQ](https://report.cybertip.org/faqs)
- [Cloudflare R2 bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)
- [Cloudflare R2 lifecycle rules](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)
