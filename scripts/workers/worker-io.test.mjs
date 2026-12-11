import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {createHash} from 'node:crypto';
import {streamObjectBodyToFile} from './worker-io.mjs';

const streamedBody=chunks=>({transformToWebStream:()=>Readable.toWeb(Readable.from(chunks))});

test('streams a storage body to disk and hashes it without buffering the full object',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'rebur-worker-io-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const content=Buffer.from('a large upload arrives in chunks');
  const destination=join(directory,'source');
  const result=await streamObjectBodyToFile(streamedBody([content.subarray(0,7),content.subarray(7)]),destination,content.byteLength);
  assert.deepEqual(await readFile(destination),content);
  assert.equal(result.byteSize,content.byteLength);
  assert.equal(result.sha256,createHash('sha256').update(content).digest('hex'));
});

test('rejects an object whose streamed size differs from its reserved upload size',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'rebur-worker-io-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  await assert.rejects(streamObjectBodyToFile(streamedBody([Buffer.from('wrong size')]),join(directory,'source'),99),error=>error.code==='size_mismatch');
});
