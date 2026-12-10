import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,removePost,loadData} from '../../domain/model';
import {createBoost,toggleBoost,sponsoredEntries,boostEnded} from '../../domain/boosts';
import {postAnalytics} from './analytics';
import {searchPosts} from '../discovery/search';
const now=Date.now();
function fixture(){const d=structuredClone(seed);d.current='owner';d.people.push({id:'owner',name:'Owner',username:'owner',bio:'',color:'sage'});d.posts=Array.from({length:15},(_,i)=>({id:'p'+i,author:i===14?'owner':'sam',text:'Repair workshop guide',topic:'',created:now-i*1000}));d.replies=[];return d;}
test('boost previews require ownership, valid plans and placements and never create billing data',()=>{
 const d=fixture();assert.equal(createBoost(d,'p0',0,['feed'],''),d);assert.equal(createBoost(d,'p14',9,['feed'],''),d);assert.equal(createBoost(d,'p14',0,[],''),d);
 const created=createBoost(d,'p14',1,['feed','search'],'repair',now,'b1');assert.equal(created.boosts?.[0].status,'preview');assert.equal(created.boosts?.[0].budgetCents,1500);assert.equal(created.boosts?.[0].days,3);assert.equal('payment' in created.boosts![0],false);assert.equal(d.boosts,undefined);
 const second=createBoost(created,'p14',0,['feed'],'',now,'b2');assert.equal(second.boosts?.[0].status,'paused');const resumed=toggleBoost(second,'b1',now);assert.equal(resumed.boosts?.[1].status,'paused');assert.equal(resumed.boosts?.[0].status,'preview');
 assert.equal(toggleBoost({...created,current:'sam'},'b1',now).boosts?.[0].status,'preview');assert.ok(boostEnded(created.boosts![0],now+4*86400000));assert.equal(toggleBoost(created,'b1',now+4*86400000),created);
});
test('sponsored preview slots stay relevant, capped, deduplicated and distinct from organic ranking',()=>{
 const d=fixture(),created=createBoost(d,'p14',0,['feed','search'],'repair',now,'b1');
 assert.deepEqual(searchPosts(created,'repair').map(p=>p.id),searchPosts(d,'repair').map(p=>p.id));
 const listed=sponsoredEntries(created,searchPosts(created,'repair'),'search','repair',now);assert.equal(listed[3].boost?.id,'b1');assert.equal(listed.filter(e=>e.post.id==='p14').length,1);
 assert.equal(sponsoredEntries(created,[],'search','unknown',now).length,0);
 assert.equal(sponsoredEntries(created,created.posts,'search','unrelated',now).some(e=>e.boost),false);
 created.blocks.owner=['sam'];assert.ok(sponsoredEntries(created,created.posts,'feed','',now).every(e=>e.post.author==='owner'));
 created.dislikes={p14:['owner']};assert.ok(sponsoredEntries(created,created.posts,'feed','',now).every(e=>!e.boost));
 assert.ok(sponsoredEntries(toggleBoost(created,'b1',now),created.posts,'feed','',now).every(e=>!e.boost));
 assert.ok(sponsoredEntries(created,created.posts,'feed','',now+2*86400000).every(e=>!e.boost));
 const removed=removePost(created,'p14');assert.equal(removed.boosts?.length,0);
 let stored=JSON.stringify(created);Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});assert.equal(loadData().data.boosts?.length,1);stored=JSON.stringify({...created,boosts:[{id:'bad'}]});assert.ok(loadData().warning);
});
test('analytics pairs events, excludes creator traffic, separates paid preview and uses null for unavailable CTR',()=>{
 const d=fixture(),p=d.posts[14];d.posts[14].views=10;d.likes[p.id]=['owner','sam'];d.saves.sam=[p.id];d.replies=[{id:'r',author:'sam',post:p.id,text:'Reply',created:now}];
 d.engagement=[];
 assert.equal(postAnalytics(d,p,30,now).rate,null);
 for(const [viewer,context] of [['guest:one','search:repair'],['guest:two','feed'],['guest:three','direct'],['guest:four','boost:b1:feed'],['person:owner','search:repair']])for(const kind of ['impression','click','read'] as const)d.engagement.push({post:p.id,viewer,context,kind,at:now,position:3});
 d.engagement.push({post:p.id,viewer:'guest:orphan',context:'feed',kind:'click',at:now},{post:p.id,viewer:'guest:old',context:'feed',kind:'impression',at:now-40*86400000});
 const stats=postAnalytics(d,p,30,now);assert.equal(stats.views,10);assert.equal(stats.impressions,3);assert.equal(stats.opens,4);assert.equal(stats.resultClicks,3);assert.equal(stats.rate,1);assert.equal(stats.reads,4);assert.equal(stats.likes,2);assert.equal(stats.saves,1);assert.equal(stats.replies,1);assert.equal(stats.queries[0].query,'repair');
 assert.equal(postAnalytics(d,p,30,now,'b1').impressions,1);assert.equal(postAnalytics(d,p,null,now).impressions,4);
});
