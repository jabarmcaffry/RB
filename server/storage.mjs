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
export async function presignUpload(key, contentType) {
  const command = new PutObjectCommand({ Bucket: quarantineBucket(), Key: key, ContentType: contentType, Metadata: { 'upload-state': 'quarantine' } });
  return getSignedUrl(configured(), command, { expiresIn: 300, signableHeaders: new Set(['content-type']) });
}
export async function presignPrivateRead(bucket, key) {
  return getSignedUrl(configured(), new GetObjectCommand({ Bucket: bucket, Key: key, ResponseCacheControl: 'no-store' }), { expiresIn: 90 });
}
export async function headQuarantinedObject(key) { return configured().send(new HeadObjectCommand({ Bucket: quarantineBucket(), Key: key })); }
export async function readQuarantinedObject(key) { return configured().send(new GetObjectCommand({ Bucket: quarantineBucket(), Key: key })); }
export async function storeQuarantinedObject(key, source, contentType, contentLength) { return configured().send(new PutObjectCommand({ Bucket: quarantineBucket(), Key: key, Body: source, ContentType: contentType, ContentLength: contentLength, CacheControl: 'private, no-store' })); }
export async function storeApprovedObject(key, source, contentType, contentLength) { return configured().send(new PutObjectCommand({ Bucket: approvedBucket(), Key: key, Body: source, ContentType: contentType, ContentLength: contentLength, CacheControl: 'public, max-age=31536000, immutable' })); }
export async function deleteObject(bucket, key) { return configured().send(new DeleteObjectCommand({ Bucket: bucket, Key: key })); }
export async function healthR2() {
  try { const client = configured(); await Promise.all([client.send(new HeadBucketCommand({ Bucket: quarantineBucket() })), client.send(new HeadBucketCommand({ Bucket: approvedBucket() }))]); return { configured: true, healthy: true }; }
  catch { return { configured: !!process.env.R2_ENDPOINT_URL && !!process.env.R2_ACCESS_KEY_ID && !!process.env.R2_SECRET_ACCESS_KEY, healthy: false }; }
}
