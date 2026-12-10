# Restricted child safety response procedure

**Status: internal operating procedure draft.** Rebur must assign trained, specifically authorized reviewers before using this procedure for live cases. Reviewers can use the public CyberTipline form without provider credentials. Rebur should separately confirm provider contact and reporting requirements with NCMEC and counsel. This document is operational guidance, not legal advice or a substitute for NCMEC instructions, applicable law, or counsel.

## Launch prerequisites

1. Confirm with counsel that Rebur and the relevant service are covered by the applicable provider reporting requirements and identify the responsible legal entity and point of contact.
2. A reviewer can submit manually through NCMEC's public CyberTipline at [report.cybertip.org](https://report.cybertip.org/) without a Rebur integration or provider login. Prepare the facts before starting: NCMEC says an unfinished public form is not saved. Separately, because Rebur is a service provider, have counsel confirm whether Rebur must also register its provider contact information with NCMEC. NCMEC directs prospective Electronic Service Providers (ESPs) to `ESPteam@ncmec.org`; this is provider onboarding, not a prerequisite for using the public form. Do not claim the public form alone satisfies every provider-specific obligation without confirmation. Ask NCMEC how a provider should securely supply source files; the public form does not accept attachments.
3. Name a primary and backup restricted reviewer, an escalation contact, and an after-hours coverage path. Grant the `restricted_reviewer` role only to trained people who need it. Test access revocation and the urgent escalation path.
4. Confirm the private evidence bucket, `cases/` retention lock, R2 credentials, audit trail, and restoration procedure. The admin health panel's retention values are operator attestations, not Cloudflare verification.
5. Train reviewers to use the least-exposure approach in this document. Do not use suspected illegal material in training or testing.

## Case response

### 1. Contain and restrict

- Keep the post unpublished or remove it from public access immediately under the existing moderation controls. Do not wait for an automated detector or external service approval.
- Create or register a restricted case. Use platform and case identifiers, not sensitive descriptions or attachments, in the case notes.
- Restrict access to authorized reviewers. Do not notify or contact the account owner about a suspected report unless counsel/NCMEC or an applicable process directs otherwise.
- A detector result, user report, or reviewer flag is a signal for assessment, not proof or by itself a legal finding.

### 2. Assess and escalate promptly

- Assign one reviewer and record the start time, source of the signal, identifiers available in Rebur, and the reviewer's factual rationale. Record timestamps in UTC.
- Limit exposure to what is necessary to make the assessment. Do not download, duplicate, forward, screenshot, or circulate suspected material outside the approved systems and reporting workflow. Do not put depictions or explicit descriptions in internal notes, chat, tickets, or logs. If NCMEC's secure reporting form requires a factual description, enter it only in that form and preserve the submitted report through the restricted case workflow.
- If a child is in immediate danger, call 911 and use the designated emergency/law-enforcement escalation path; do not wait for the queue or a detector. NCMEC's 24/7 call center is 1-800-843-5678. Submit through the public CyberTipline form and follow NCMEC's instructions.
- If the reviewer is uncertain, escalate at once to the designated senior reviewer/counsel contact. Escalation must not become a reason to delay a report once the provider has actual knowledge that triggers a statutory duty.
- Record one of: report required, no report indicated, or escalated/undetermined. Record concise facts and reasoning, not a conclusion inferred from an automated score alone. A follow-up target entered in the admin UI is an internal reminder, not a statutory deadline.

### 3. Submit manually through NCMEC's public CyberTipline


#### Public form sequence (no account)

1. Go to [report.cybertip.org](https://report.cybertip.org/) and start a report. This is the public form and does not require a provider account. Select the category that best matches the known facts.
2. Complete the form with accurate information already available to Rebur. Identify Rebur and the person submitting on the company's behalf where the form allows. Include relevant service context, post/profile/account identifiers or URLs, dates and times with timezone, and other requested information already lawfully collected. Separate observations from inferences. Mark unknown information as unknown; do not guess or gather extra data just to fill optional fields.
3. The public form does not accept file attachments. Do not download, screenshot, email, or circulate suspected material to work around this. Note in the form that relevant source material is held by the service and ask how NCMEC wants a provider to supply it securely. Submit the available factual report promptly; then use the assigned report number to call NCMEC at 1-800-843-5678 to provide additional information and ask for instructions on source material. Do not use public links or personal devices for transfer. If a child is in immediate danger, call 911 as well.
4. Review for accuracy, submit, and wait for the success confirmation. Record the report number and actual submission time. An unfinished form is not saved, and a draft or failed submission is not a completed report. NCMEC's public FAQ says a submitted report cannot be canceled; contact NCMEC to correct or supplement it rather than submitting duplicates casually.
5. Immediately open the restricted case in Rebur, choose **Record completed NCMEC submission**, enter the report number, select **NCMEC web form**, record the completion time, and enter the non-media information actually submitted. Then choose **Preserve and verify evidence**. Do not resolve the restricted case until preservation is verified and any NCMEC follow-up is recorded.

NCMEC also documents a separate ESP company workflow, including a provider web form/API. That is distinct from the public form above. If Rebur establishes ESP access later, follow the provider portal's current instructions for source-file submission. API upload behavior does not establish what the public form accepts; the public form FAQ says attachments cannot be submitted there.

- Provide accurate, relevant information requested by NCMEC and reasonably available to Rebur. Distinguish observed facts from inference. Do not invent missing values or collect new data solely to fill optional fields without an approved basis.
- Record the accepted CyberTipline report number, submission method, completed-submission timestamp, submitting reviewer, and any NCMEC follow-up instructions in the restricted case after submission succeeds.
- If the public form is unavailable or submission fails, record the error and time in restricted operational metadata, contact NCMEC by phone, notify the on-call escalation contact, and keep the content held. Do not mark the case submitted or resolved until a report is accepted. This operational fallback does not change any legal timing obligation.

### 4. Preserve after a completed report

- A completed CyberTipline report triggers the one-year preservation rule in 18 U.S.C. § 2258A(h). Preserve the report contents and reasonably accessible contextual files that may provide context or additional information about the reported material or person. Protect preserved material in a secure location and limit access to what is necessary.
- In the report-submission dialog, record the non-media information actually submitted to NCMEC, excluding credentials and media bytes. After the accepted report ID and exact completion time are recorded, promptly use **Preserve and verify evidence** in the Child Safety Center. The server copies the report record, original source media, and available post context to the separate private evidence bucket, checks source size and SHA-256, verifies stored object metadata, and writes an audited manifest. After successful verification, the temporary report record is cleared from the case row. Keep the case open until this succeeds.
- Do not use this bucket as a general review queue or store every flag there. Copy only the material/context selected for the completed report and required preservation, plus any separately authorized legal hold. Keep unrelated material out.
- The current `cases/` bucket lock is configured for 400 days as a practical margin over one year. The app checks whether the configured duration can cover a full year from the reported submission time; it fails closed when it cannot. Do not shorten or remove the lock while it protects active preservation records. Do not claim Cloudflare has verified the setting based only on Render environment variables.
- If the source is unavailable, integrity verification fails, the bucket/lock is unhealthy, or retention will expire too soon, record a preservation failure, escalate immediately to the security owner, and keep the case open. Do not substitute a text reference for a verified copy.
- Preserve longer only under a documented legal hold or another approved basis. Before any release/deletion after the required period, check for NCMEC/law-enforcement requests, legal process, active holds, and applicable privacy/retention policy; record who authorized the action and why. The 400-day lock may prevent early deletion; plan around that before uploading.

### 5. Record the minimum necessary audit trail

Record in the restricted case and append-only audit log:

- Case ID, platform post/media/account identifiers, and the relevant event times.
- Signal source and reason code; reviewer identity; assignment, status changes, decision and concise factual rationale; escalations and their recipients/times.
- The NCMEC report ID, method, completed-submission time, and any NCMEC direction needed to act.
- For preserved objects: source SHA-256, content type and byte size, source receipt time when available, copy/verification time, restricted object reference, preservation-through date, and each authorized access/change. The non-media report record is in the evidence object; the case view and audit summary retain its reference/digest, not its contents.
- Errors, retries, storage/retention failures, and corrective actions.

Capture IP addresses, device identifiers, original filenames, or other contextual fields only when already lawfully collected, relevant, reasonably available, and requested/appropriate under the approved reporting process. Never guess. Do not place raw content, signed URLs, credentials, or sensitive depictions in general application logs, analytics, or support tickets.

## What the law does and does not say

18 U.S.C. § 2258A requires a covered provider to report as soon as reasonably possible after obtaining actual knowledge of facts or circumstances within the statute's mandatory category. The statute's listed apparent-violation categories include specified offenses involving CSAM, sex trafficking of a minor, and enticement; reviewers should follow the current statute and counsel-approved rules rather than treating this as a legal element checklist. It expressly does not require providers to monitor users/content or affirmatively search, screen, or scan for those facts. That does not remove reporting duties after actual knowledge, nor the preservation duty after a completed provider report. The statute requires one-year preservation of report contents and reasonably accessible context, with secure storage and access limited to what is necessary. Apply the law with counsel to Rebur's specific service and circumstances.

## Current product boundary

- Admin restricted cases record metadata and report/preservation status; the app does not submit CyberTipline reports or export source media to NCMEC. A reviewer can submit manually through the public form, but cannot attach media there. Rebur still needs NCMEC guidance on provider contact registration and an approved secure source-file path. The reviewer records the non-media fields submitted and accepted report number; the app archives that record with available source context after submission.
- The app does not preview restricted case media or use external automated safety integrations. Restricted cases stay held until an authorized reviewer records the reporting decision and completes the applicable evidence-preservation step.
- Evidence storage is separate from routine media review. Copying is available only after the report is recorded as submitted, and it fails closed if the evidence bucket or retention attestation is missing.
- This procedure does not authorize viewing, downloading, or circulating suspected material beyond what is needed in approved systems and processes.

## Official references

- [18 U.S.C. § 2258A](https://uscode.house.gov/us/usc/119-118/t18/s2258A/)
- [NCMEC ESP registration information](https://www.missingkids.org/theissues/csam)
- [NCMEC CyberTipline Reporting API documentation](https://report.cybertip.org/ispws/documentation/index.html)
- [NCMEC public CyberTipline form](https://report.cybertip.org/)
- [NCMEC public form FAQs](https://report.cybertip.org/faqs)
- [NCMEC CyberTipline](https://www.missingkids.org/gethelpnow/cybertipline)
- [Cloudflare R2 bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)
