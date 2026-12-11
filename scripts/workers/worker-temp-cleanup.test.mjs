import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,join} from 'node:path';
import {cleanupAbandonedWorkerTempDirectories,createWorkerTempDirectory} from './worker-io.mjs';

test('worker temp cleanup removes orphaned scratch dirs but preserves active and unrelated dirs',async t=>{
  const root=await mkdtemp(join(tmpdir(),'rebur-worker-cleanup-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const active=await createWorkerTempDirectory('rebur-media-',root);
  const stale=await mkdtemp(join(root,'rebur-media-'));
  await writeFile(join(stale,'.rebur-owner'),JSON.stringify({pid:999999999}));
  await mkdtemp(join(root,'rebur-video-poster-'));
  const unrelated=await mkdtemp(join(root,'unrelated-'));
  const removed=await cleanupAbandonedWorkerTempDirectories(root,pid=>pid===process.pid);
  assert.equal(removed,2);
  assert.deepEqual((await readdir(root)).sort(),[basename(active),basename(unrelated)].sort());
});
