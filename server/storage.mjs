import { S3Client, HeadBucketCommand, HeadObjectCommand, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

let client;
function configured() {
  const { R2_ENDPOINT_URL, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!R2_ENDPOINT_URL || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) throw Object.assign(new Error('Cloudflare R2 is not configured'), { status: 503, code: 'storage_unavailable' });
  client ??= new S3Client({ region: 'auto', endpoint: R2_ENDPOINT_URL, forcePathStyle: true, credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
  return client;
}
export function quarantineBucket() { if (!process.env.R2_QUARANTINE_BUCKET) throw Object.assign(new Error('R2 quarantine bucket is not configured'), { status: 503, code: 'storage_unavailable' }); return process.env.R2_QUARANTINE_BUCKET; }
export function approvedBucket() { if (!process.env.R2_APPROVED_BUCKET) throw Object.assign(new Error('R2 approved bucket is not configured'), { status: 503, code: 'storage_unavailable' }); return process.env.R2_APPROVED_BUCKET; }
export function restrictedEvidenceBucket() { if (!process.env.R2_EVIDENCE_BUCKET) throw Object.assign(new Error('Create a separate private Cloudflare R2 evidence bucket and set R2_EVIDENCE_BUCKET'), { status: 503, code: 'evidence_storage_unavailable' });if(process.env.R2_EVIDENCE_BUCKET===process.env.R2_QUARANTINE_BUCKET||process.env.R2_EVIDENCE_BUCKET===process.env.R2_APPROVED_BUCKET)throw Object.assign(new Error('R2_EVIDENCE_BUCKET must be separate from quarantine and approved media buckets'),{status:503,code:'evidence_storage_misconfigured'});if(process.env.R2_EVIDENCE_RETENTION_CONFIRMED!=='true'||Number(process.env.R2_EVIDENCE_RETENTION_DAYS)<400)throw Object.assign(new Error('Configure and verify a Cloudflare R2 bucket-lock rule for cases/ with at least 400 days of retention, then set the R2 evidence retention variables'),{status:503,code:'evidence_retention_unconfigured'});return process.env.R2_EVIDENCE_BUCKET; }
export async function presignUpload(key, contentType) {
  const command = new PutObjectCommand({ Bucket: quarantineBucket(), Key: key, ContentType: contentType, Metadata: { 'upload-state': 'quarantine' } });
  return getSignedUrl(configured(), command, { expiresIn: 300, signableHeaders: new Set(['content-type']) });
}
export async function presignPrivateRead(bucket, key) {
  return getSignedUrl(configured(), new GetObjectCommand({ Bucket: bucket, Key: key, ResponseCacheControl: 'no-store' }), { expiresIn: 90 });
}
export async function headQuarantinedObject(key) { return configured().send(new HeadObjectCommand({ Bucket: quarantineBucket(), Key: key })); }
export async function readQuarantinedObject(key) { return configured().send(new GetObjectCommand({ Bucket: quarantineBucket(), Key: key })); }
export async function readApprovedObject(key,{range,signal}={}) {
  return configured().send(new GetObjectCommand({Bucket:approvedBucket(),Key:key,Range:range}),{abortSignal:signal});
}
export async function headRestrictedEvidenceObject(key) { return configured().send(new HeadObjectCommand({ Bucket: restrictedEvidenceBucket(), Key: key })); }
export async function storeRestrictedEvidenceObject(key, source, contentType, contentLength, sha256, caseId) { return configured().send(new PutObjectCommand({ Bucket: restrictedEvidenceBucket(), Key: key, Body: source, ContentType: contentType, ContentLength: contentLength, CacheControl: 'private, no-store', Metadata: { 'case-id': caseId, 'source-sha256': sha256 } })); }
export async function storeQuarantinedObject(key, source, contentType, contentLength) { return configured().send(new PutObjectCommand({ Bucket: quarantineBucket(), Key: key, Body: source, ContentType: contentType, ContentLength: contentLength, CacheControl: 'private, no-store' })); }
export async function storeApprovedObject(key, source, contentType, contentLength) { return configured().send(new PutObjectCommand({ Bucket: approvedBucket(), Key: key, Body: source, ContentType: contentType, ContentLength: contentLength, CacheControl: 'private, no-store' })); }
export async function deleteObject(bucket, key) { return configured().send(new DeleteObjectCommand({ Bucket: bucket, Key: key })); }
export async function healthR2() {
  const retentionDays=Number(process.env.R2_EVIDENCE_RETENTION_DAYS);const evidenceReady=!!process.env.R2_EVIDENCE_BUCKET&&process.env.R2_EVIDENCE_RETENTION_CONFIRMED==='true'&&Number.isInteger(retentionDays)&&retentionDays>=400;const configuredAll=!!process.env.R2_ENDPOINT_URL&&!!process.env.R2_ACCESS_KEY_ID&&!!process.env.R2_SECRET_ACCESS_KEY&&!!process.env.R2_QUARANTINE_BUCKET&&!!process.env.R2_APPROVED_BUCKET&&evidenceReady;
  try { const client = configured(); const buckets=[client.send(new HeadBucketCommand({ Bucket: quarantineBucket() })),client.send(new HeadBucketCommand({ Bucket: approvedBucket() }))];if(evidenceReady)buckets.push(client.send(new HeadBucketCommand({Bucket:restrictedEvidenceBucket()})));await Promise.all(buckets);return {configured:configuredAll,healthy:configuredAll,evidenceBucketConfigured:!!process.env.R2_EVIDENCE_BUCKET,evidenceRetentionConfirmed:process.env.R2_EVIDENCE_RETENTION_CONFIRMED==='true',evidenceRetentionDays:Number.isInteger(retentionDays)?retentionDays:0}; }
  catch { return { configured: configuredAll, healthy: false, evidenceBucketConfigured:!!process.env.R2_EVIDENCE_BUCKET,evidenceRetentionConfirmed:process.env.R2_EVIDENCE_RETENTION_CONFIRMED==='true',evidenceRetentionDays:Number.isInteger(retentionDays)?retentionDays:0 }; }
}
