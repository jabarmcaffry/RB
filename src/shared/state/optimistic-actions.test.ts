import test from 'node:test';
import assert from 'node:assert/strict';
import {createOptimisticStore,actionRequest} from './optimistic-actions';
function deferred<T>(){let resolve!:(value:T)=>void,reject!:(error:Error)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('actions appear before a response, roll back only their own change, and preserve background updates',async()=>{
  const store=createOptimisticStore({account:'a',liked:false,saved:false,count:0},state=>state.account),first=deferred<void>(),second=deferred<void>();
  let error='';
  const like=store.run({key:'like',apply:s=>({...s,liked:true}),send:()=>first.promise,failure:e=>{error=e.message;}});
  const save=store.run({key:'save',apply:s=>({...s,saved:true}),send:()=>second.promise});
  assert.deepEqual(store.getSnapshot(),{account:'a',liked:true,saved:true,count:0});
  store.update(s=>({...s,count:5}));first.reject(Error('Connection lost'));await like;
  assert.deepEqual(store.getSnapshot(),{account:'a',liked:false,saved:true,count:5});assert.equal(error,'Connection lost');
  second.resolve();await save;assert.equal(store.getSnapshot().saved,true);
});

test('rapid opposite clicks render immediately but reach the server in order, including after a failed first request',async()=>{
  const store=createOptimisticStore({account:'a',liked:false},state=>state.account),first=deferred<void>(),second=deferred<void>(),calls:string[]=[];
  const a=store.run({key:'like',apply:s=>({...s,liked:true}),send:()=>{calls.push('like');return first.promise;}});
  const b=store.run({key:'like',apply:s=>({...s,liked:false}),send:()=>{calls.push('unlike');return second.promise;}});
  assert.equal(store.getSnapshot().liked,false);await tick();assert.deepEqual(calls,['like']);
  first.reject(Error('Failed'));await a;await tick();assert.deepEqual(calls,['like','unlike']);assert.equal(store.getSnapshot().liked,false);
  second.resolve();await b;assert.equal(store.getSnapshot().liked,false);
});

test('a late failure restores the most recent confirmed state, not the state before all clicks',async()=>{
  const store=createOptimisticStore({account:'a',liked:false},state=>state.account),second=deferred<void>();
  const a=store.run({key:'like',apply:s=>({...s,liked:true}),send:async()=>({liked:true}),commit:(s,result)=>({...s,...result})});
  const b=store.run({key:'like',apply:s=>({...s,liked:false}),send:()=>second.promise});
  await a;assert.equal(store.getSnapshot().liked,false);second.reject(Error('Failed'));await b;assert.equal(store.getSnapshot().liked,true);
});

test('changing active accounts aborts pending work and discards late responses and errors',async()=>{
  const store=createOptimisticStore({account:'a',value:0},state=>state.account),response=deferred<number>();let signal:AbortSignal|undefined,errors=0;
  const task=store.run({key:'edit',apply:s=>({...s,value:1}),send:s=>{signal=s;return response.promise;},commit:(s,value)=>({...s,value}),failure:()=>errors++});
  await tick();store.update({account:'b',value:8});assert.equal(signal?.aborted,true);response.resolve(99);await task;
  assert.deepEqual(store.getSnapshot(),{account:'b',value:8});assert.equal(errors,0);
});

test('HTTP failures, including rejected deletes, are surfaced instead of treated as success',async()=>{
  await assert.rejects(actionRequest(async()=>Response.json({error:'Not allowed'},{status:403}),'/api/blocks/a',{method:'DELETE'}),/Not allowed/);
});

test('actions on a freshly created post appear immediately while their requests wait for creation',async()=>{
  const store=createOptimisticStore({account:'a',posted:false,liked:false},state=>state.account),created=deferred<void>(),calls:string[]=[];
  const post=store.run({key:'post:p',apply:s=>({...s,posted:true}),send:()=>{calls.push('post');return created.promise;}});
  const like=store.run({key:'like:p',after:['post:p'],apply:s=>({...s,liked:true}),send:async()=>{calls.push('like');}});
  assert.deepEqual(store.getSnapshot(),{account:'a',posted:true,liked:true});await tick();assert.deepEqual(calls,['post']);
  created.resolve();await Promise.all([post,like]);assert.deepEqual(calls,['post','like']);
});

test('an unexpected success page cannot silently confirm a failed write',async()=>{
  await assert.rejects(actionRequest(async()=>new Response('<html>Sign in</html>'),'/api/posts',{method:'POST'}),/Could not confirm/);
});
