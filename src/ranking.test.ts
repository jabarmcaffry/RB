import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,removePost,loadData,type Data} from './model';
import {searchPosts} from './search';
import {recordEngagement,votePost,searchMultiplier,searchContext,personalizedFeed,interactionSignal} from './ranking';
const now=Date.now();
function fixture():Data{
  const d=structuredClone(seed);d.current='reader';d.people.push({id:'reader',username:'reader',name:'Reader',bio:'',color:'sage'});
  d.posts=[{id:'first',author:'maya',text:'repair '+('words '.repeat(50)),topic:'',created:now},{id:'late',author:'sam',text:('words '.repeat(50))+'repair',topic:'',created:now}];d.replies=[];return d;
}
test('opening location is a small stable boost and a late match remains searchable',()=>{
  const d=fixture();assert.deepEqual(searchPosts(d,'repair').map(p=>p.id),['first','late']);
  const first=searchMultiplier(d,d.posts[0],['repair'],'search:repair',now),late=searchMultiplier(d,d.posts[1],['repair'],'search:repair',now);
  assert.ok(first-late<=.061);assert.ok(first-late>=.059);
  d.likes.late=Array.from({length:100},(_,i)=>'user'+i);d.saves=Object.fromEntries(Array.from({length:10},(_,i)=>['saved'+i,['late']]));
  assert.equal(searchPosts(d,'repair')[0].id,'late');
});
test('maximum engagement cannot promote a partial match over full coverage',()=>{
  const d=fixture();d.posts[0].text='repair guide';d.posts[1].text='repair';
  d.likes.late=Array.from({length:1000},(_,i)=>''+i);d.dislikes={first:['reader']};d.saves=Object.fromEntries(d.likes.late.map(u=>[u,['late']]));
  assert.equal(searchPosts(d,'repair guide')[0].id,'first');
  assert.deepEqual(searchPosts(d,'unrelated'),[]);
  const score=searchMultiplier(d,d.posts[1],['repair'],'search:repair',now);assert.ok(score<1.29);
});
test('votes are mutually exclusive, reversible, and keep existing likes',()=>{
  const d=fixture();d.likes.first=['sam'];
  const liked=votePost(d,'first','reader','like');assert.deepEqual(liked.likes.first,['sam','reader']);
  const disliked=votePost(liked,'first','reader','dislike');assert.deepEqual(disliked.likes.first,['sam']);assert.deepEqual(disliked.dislikes?.first,['reader']);
  const cleared=votePost(disliked,'first','reader','dislike');assert.deepEqual(cleared.dislikes?.first,[]);assert.deepEqual(d.likes.first,['sam']);
  assert.equal(votePost(d,'missing','reader','like'),d);
});
test('engagement requires exposure and click, separates queries and deduplicates daily viewers',()=>{
  let d=fixture();const e={post:'first',viewer:'guest:a',context:searchContext('REPAIR!'),at:now,position:0};
  assert.equal(recordEngagement(d,{...e,kind:'click'}),d);
  assert.equal(recordEngagement(d,{...e,kind:'read'}),d);
  d=recordEngagement(d,{...e,kind:'impression'});assert.equal(recordEngagement(d,{...e,kind:'impression'}),d);
  d=recordEngagement(d,{...e,kind:'click'});d=recordEngagement(d,{...e,kind:'read'});
  assert.equal(d.engagement?.length,3);assert.equal(recordEngagement(d,{...e,kind:'read'}),d);
  assert.ok(interactionSignal(d,'first',e.context,now)>0);assert.equal(interactionSignal(d,'first','search:other',now),0);
  assert.ok(interactionSignal(d,'first',e.context,now)<.4); // one click isn't overwhelming
  assert.equal(recordEngagement(d,{...e,viewer:'guest:b',kind:'impression'}).engagement?.length,4);
  assert.equal(recordEngagement(d,{...e,at:now+86400000,kind:'impression'}).engagement?.length,4);
  assert.equal(recordEngagement(d,{...e,at:NaN,kind:'impression'}),d);
});
test('feed combines followed authors, interests, friend endorsements, discovery and author variety',()=>{
  const d=fixture();d.follows.reader=['maya'];d.likes.first=['reader'];
  d.posts=Array.from({length:12},(_,i)=>({id:'post'+i,author:i<6?'maya':'sam',text:i===11?'conference photography':'repair workshop guide',topic:'',created:now-i*1000}));
  d.likes.post0=['reader'];
  const feed=personalizedFeed(d,now);
  assert.equal(feed[0].author,'maya');assert.ok(feed.some(p=>p.author==='sam'));
  assert.equal(feed[4].id,'post11');
  for(let i=2;i<feed.length-2;i++)assert.ok(!(feed[i].author===feed[i-1].author&&feed[i].author===feed[i-2].author));
  d.blocks.reader=['sam'];assert.ok(personalizedFeed(d,now).every(p=>p.author==='maya'));
});
test('meaningful reading and saved/reposted content influence interests, dislike reduces interest',()=>{
  const d=fixture();d.posts=[{...d.posts[0],text:'repair woodworking workshop'},{...d.posts[1],text:'conference photography'},{id:'related',author:'eli',text:'woodworking workshop repair',topic:'',created:now}];
  d.saves.reader=['first'];assert.ok(personalizedFeed(d,now).findIndex(p=>p.id==='related')<personalizedFeed(d,now).findIndex(p=>p.id==='late'));
  d.saves.reader=[];d.dislikes={first:['reader']};assert.equal(personalizedFeed(d,now)[0].id,'late');
});
test('engagement retention, persistence validation, migration and deletion cleanup',()=>{
  const d=fixture();d.preferences={reader:'following'};d.dislikes={first:['reader']};
  d.engagement=[{post:'first',viewer:'person:reader',context:'feed',kind:'share',at:now-100*86400000}];
  const recorded=recordEngagement(d,{post:'first',viewer:'person:reader',context:'share',kind:'share',at:now});assert.equal(recorded.engagement?.length,1);
  let stored=JSON.stringify(recorded);Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});
  const loaded=loadData().data;assert.equal(loaded.preferences?.reader,'for-you');assert.equal(loaded.engagement?.length,1);
  const removed=removePost(loaded,'first');assert.equal(removed.dislikes?.first,undefined);assert.equal(removed.engagement?.length,0);
  stored=JSON.stringify({...d,engagement:[{kind:'fake'}]});assert.ok(loadData().warning);
  stored=JSON.stringify({...d,dislikes:{first:42}});assert.ok(loadData().warning);
});

test('freshness and recent distinct discussion participants refine equal text matches',()=>{
  const d=fixture();d.posts[0].text=d.posts[1].text='repair guide';d.posts[0].created=now-90*86400000;
  assert.equal(searchPosts(d,'repair guide')[0].id,'late');
  d.posts[0].created=d.posts[1].created;
  d.replies=[{id:'a',post:'first',author:'reader',text:'Experience',created:now},{id:'b',post:'first',author:'sam',text:'Another perspective',created:now}];
  assert.equal(searchPosts(d,'repair guide')[0].id,'first');
  const score=searchMultiplier(d,d.posts[0],['repair'],'search:repair',now);
  d.replies.push({id:'c',post:'first',author:'reader',text:'Again',created:now});
  assert.equal(searchMultiplier(d,d.posts[0],['repair'],'search:repair',now),score);
  d.replies=d.replies.map(r=>({...r,created:now-8*86400000}));
  assert.ok(searchMultiplier(d,d.posts[0],['repair'],'search:repair',now)<score);
});

test('feed reading and sharing infer interests and followed endorsements surface unfamiliar authors',()=>{
  let d=fixture();d.posts[0].text='woodworking workshop repair';d.posts[1].text='conference photography';
  d.posts.push({id:'related',author:'eli',text:'woodworking workshop repair',topic:'',created:now});
  for(const kind of ['impression','click','read'] as const)d=recordEngagement(d,{post:'first',viewer:'person:reader',context:'direct',kind,at:now});
  assert.ok(personalizedFeed(d,now).findIndex(p=>p.id==='related')<personalizedFeed(d,now).findIndex(p=>p.id==='late'));
  d.engagement=[];d.follows.reader=['maya'];d.posts[1].created=now-86400000;
  const before=personalizedFeed(d,now).findIndex(p=>p.id==='late');d.likes.late=['maya'];
  assert.ok(personalizedFeed(d,now).findIndex(p=>p.id==='late')<before);
  d.follows.reader=[];d.likes={};d=recordEngagement(d,{post:'first',viewer:'person:reader',context:'share',kind:'share',at:now});
  assert.ok(personalizedFeed(d,now).findIndex(p=>p.id==='related')<personalizedFeed(d,now).findIndex(p=>p.id==='late'));
});
