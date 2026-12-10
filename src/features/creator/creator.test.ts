import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,loadData} from '../../domain/model';
import {postAnalytics} from './analytics';
const now=Date.now();
function fixture(){const d=structuredClone(seed);d.current='owner';d.people.push({id:'owner',name:'Owner',username:'owner',bio:'',color:'sage'});d.posts=Array.from({length:15},(_,i)=>({id:'p'+i,author:i===14?'owner':'sam',text:'Repair workshop guide',topic:'',created:now-i*1000}));d.replies=[];return d;}
test('analytics pairs events, excludes creator and retired boost-preview traffic',()=>{
 const d=fixture(),p=d.posts[14];d.posts[14].views=10;d.likes[p.id]=['owner','sam'];d.saves.sam=[p.id];d.replies=[{id:'r',author:'sam',post:p.id,text:'Reply',created:now}];d.engagement=[];
 assert.equal(postAnalytics(d,p,30,now).rate,null);
 for(const [viewer,context] of [['guest:one','search:repair'],['guest:two','feed'],['guest:three','direct'],['guest:four','boost:b1:feed'],['person:owner','search:repair']])for(const kind of ['impression','click','read'] as const)d.engagement.push({post:p.id,viewer,context,kind,at:now,position:3});
 d.engagement.push({post:p.id,viewer:'guest:orphan',context:'feed',kind:'click',at:now},{post:p.id,viewer:'guest:old',context:'feed',kind:'impression',at:now-40*86400000});
 const stats=postAnalytics(d,p,30,now);assert.equal(stats.views,10);assert.equal(stats.impressions,2);assert.equal(stats.opens,3);assert.equal(stats.resultClicks,2);assert.equal(stats.rate,1);assert.equal(stats.reads,3);assert.equal(stats.likes,2);assert.equal(stats.saves,1);assert.equal(stats.replies,1);assert.equal(stats.queries[0].query,'repair');assert.deepEqual(stats.sources.map(source=>source.label),['Search','For You','Following','Direct']);
});
test('legacy local boost previews are discarded when loading browser data',()=>{
 const legacy={...fixture(),boosts:[{id:'old-preview'}],engagement:[{post:'p14',viewer:'guest:1',context:'boost:old-preview:feed',kind:'impression',at:now,position:3}]};
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>JSON.stringify(legacy)}});
 const loaded=loadData();assert.equal(loaded.warning,undefined);assert.equal('boosts' in loaded.data,false);assert.deepEqual(loaded.data.engagement,[]);
});
