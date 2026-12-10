import test from 'node:test';
import assert from 'node:assert/strict';
import {deleteHlsObjects,hlsObjectKeys,hlsRelativeObjectKey,isHlsMasterKey} from './hls-objects.mjs';

const id='123e4567-e89b-42d3-a456-426614174000';
const master=`approved/${id}/stream/master.m3u8`;

test('maps only the known profile playlists and segments beneath a master key',()=>{
  assert.equal(isHlsMasterKey(master),true);
  assert.deepEqual(hlsObjectKeys(master),[
    master,
    `approved/${id}/stream/480p/index.m3u8`,
    `approved/${id}/stream/480p/stream.ts`,
    `approved/${id}/stream/720p/index.m3u8`,
    `approved/${id}/stream/720p/stream.ts`,
    `approved/${id}/stream/1080p/index.m3u8`,
    `approved/${id}/stream/1080p/stream.ts`,
  ]);
  assert.equal(hlsRelativeObjectKey(master,'720p/stream.ts'),`approved/${id}/stream/720p/stream.ts`);
  assert.equal(hlsRelativeObjectKey(master,'../private.txt'),null);
  assert.equal(hlsRelativeObjectKey(master,'720p/playlist.m3u8'),null);
  assert.deepEqual(hlsObjectKeys('approved/legacy.mp4'),[]);
});

test('deletes the master and all six HLS profile objects',async()=>{
  const removed=[];
  const count=await deleteHlsObjects('approved',master,{remove:async(bucket,key)=>removed.push({bucket,key})});
  assert.equal(count,7);
  assert.equal(removed.length,7);
  assert.ok(removed.every(item=>item.bucket==='approved'));
  assert.deepEqual(removed.map(item=>item.key),hlsObjectKeys(master));
});
