import test from 'node:test';
import assert from 'node:assert/strict';
import {isPublicUploadSizeAllowed,publicUploadByteLimit} from './media.mjs';

const envKeys=['UPLOAD_MAX_BYTES','UPLOAD_MAX_VIDEO_BYTES'];
const saved=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
test.after(()=>{for(const key of envKeys){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}});

test('default image and video upload caps are independent and inclusive at their boundaries',()=>{
  delete process.env.UPLOAD_MAX_BYTES;
  delete process.env.UPLOAD_MAX_VIDEO_BYTES;
  const imageLimit=100*1024*1024,videoLimit=1_000_000_000;
  assert.equal(publicUploadByteLimit('image/jpeg'),imageLimit);
  assert.equal(publicUploadByteLimit('video/mp4'),videoLimit);
  assert.equal(isPublicUploadSizeAllowed('image/jpeg',imageLimit),true);
  assert.equal(isPublicUploadSizeAllowed('image/jpeg',imageLimit+1),false);
  assert.equal(isPublicUploadSizeAllowed('video/mp4',videoLimit),true);
  assert.equal(isPublicUploadSizeAllowed('video/mp4',videoLimit+1),false);
  assert.equal(isPublicUploadSizeAllowed('video/mp4',0),false);
  assert.equal(isPublicUploadSizeAllowed('video/mp4',1.5),false);
});

test('positive integer upload cap overrides are honored while invalid overrides fail back to shared defaults',()=>{
  process.env.UPLOAD_MAX_BYTES='1234567';
  process.env.UPLOAD_MAX_VIDEO_BYTES='3456789';
  assert.equal(publicUploadByteLimit('image/png'),1234567);
  assert.equal(publicUploadByteLimit('video/webm'),3456789);
  process.env.UPLOAD_MAX_VIDEO_BYTES='-1';
  assert.equal(publicUploadByteLimit('video/webm'),1_000_000_000);
});
