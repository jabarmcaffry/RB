import test from 'node:test';
import assert from 'node:assert/strict';
import {createStateWriter} from './state-writer';

function harness(write:(payload:string,signal:AbortSignal)=>Promise<Response>){
  let id=0;
  const timers=new Map<number,{fn:()=>void;delay:number}>(),errors:string[]=[];
  const writer=createStateWriter(write,error=>errors.push(error),{
    set:(fn,delay)=>{const next=++id;timers.set(next,{fn,delay});return next as unknown as ReturnType<typeof setTimeout>;},
    clear:timer=>{timers.delete(timer as unknown as number);},
  });
  const fire=async()=>{const next=timers.entries().next().value;assert.ok(next);timers.delete(next[0]);next[1].fn();await new Promise(resolve=>setImmediate(resolve));};
  return {writer,timers,errors,fire};
}

test('navigation with unchanged state does not save again, and bursts save only the newest state',async()=>{
  const writes:string[]=[];
  const h=harness(async payload=>{writes.push(payload);return new Response('{}');});
  h.writer.update('initial');h.writer.update('newer');h.writer.update('latest');
  assert.equal(h.timers.size,1);await h.fire();
  assert.deepEqual(writes,['latest']);
  for(let i=0;i<100;i++)h.writer.update('latest');
  assert.equal(h.timers.size,0);h.writer.dispose();
});

test('activity saves serialize, retain edits made during a request, and respect Retry-After',async()=>{
  const writes:string[]=[];
  let resolveFirst!:(response:Response)=>void;
  const h=harness(async payload=>{writes.push(payload);return writes.length===1?new Promise(resolve=>{resolveFirst=resolve;}):new Response('{}');});
  h.writer.update('first');await h.fire();
  h.writer.update('newer');h.writer.update('latest');
  assert.equal(h.timers.size,0,'no overlapping write can bypass the pending response');
  resolveFirst(new Response('{}',{status:429,headers:{'retry-after':'30'}}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal([...h.timers.values()][0].delay,30_000);
  h.writer.update('changed during retry');
  assert.equal([...h.timers.values()][0].delay,30_000);
  await h.fire();
  assert.deepEqual(writes,['first','changed during retry']);
  assert.equal(h.errors.at(-1),'');assert.equal(h.timers.size,0);h.writer.dispose();
});

test('failed saves retry the current data, and changing accounts aborts queued and active saves',async()=>{
  let attempts=0,signal:AbortSignal|undefined;
  const h=harness(async(_payload,active)=>{signal=active;if(++attempts===1)throw Error('offline');return new Response('{}');});
  h.writer.update('settings');await h.fire();assert.equal(h.errors.at(-1),'offline');
  assert.equal([...h.timers.values()][0].delay,5000);
  await h.fire();assert.equal(attempts,2);assert.equal(h.errors.at(-1),'');
  h.writer.update('pending');h.writer.dispose();
  assert.equal(h.timers.size,0);assert.equal(signal?.aborted,true);
});
