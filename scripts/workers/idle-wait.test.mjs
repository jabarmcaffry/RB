import test from 'node:test';
import assert from 'node:assert/strict';
import {createIdleWaiter,nextMediaJobDelay,MAX_IDLE_MS} from './idle-wait.mjs';

test('an idle worker resumes as soon as it is woken, even if the wake came first',async()=>{
  const idle=createIdleWaiter();
  idle.wake();await idle.wait(60_000);
  const waiting=idle.wait(60_000);idle.wake();await waiting;
});

test('the next check follows the next due job and is capped when the queue is empty',async()=>{
  assert.equal(await nextMediaJobDelay(async()=>[{wait:null}]),MAX_IDLE_MS);
  assert.equal(await nextMediaJobDelay(async()=>[{wait:'30000'}]),30_000);
  assert.equal(await nextMediaJobDelay(async()=>[{wait:'-5'}]),1000);
});
