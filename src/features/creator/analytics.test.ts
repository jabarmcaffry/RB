import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../../domain/model';
import {postAnalytics} from './analytics';

test('post analytics pair tracked traffic, break it down by source and exclude creator and out-of-range activity',()=>{
 const data=structuredClone(seed),post={...data.posts[0],author:'maya',views:12};
 data.current='maya';data.posts=[post];
 const now=1_800_000_000_000,day=86_400_000;
 data.engagement=[
  {post:post.id,viewer:'guest:one',context:'feed',kind:'impression',at:now-1000,position:0},
  {post:post.id,viewer:'guest:one',context:'feed',kind:'click',at:now-900,position:0},
  {post:post.id,viewer:'guest:one',context:'feed',kind:'read',at:now-800,position:0},
  {post:post.id,viewer:'guest:two',context:'search:gardening',kind:'impression',at:now-700,position:1},
  {post:post.id,viewer:'guest:two',context:'search:gardening',kind:'click',at:now-600,position:1},
  {post:post.id,viewer:'guest:two',context:'search:gardening',kind:'read',at:now-500,position:1},
  {post:post.id,viewer:'guest:three',context:'direct',kind:'impression',at:now-400},
  {post:post.id,viewer:'guest:three',context:'direct',kind:'click',at:now-300},
  {post:post.id,viewer:'guest:three',context:'direct',kind:'read',at:now-200},
  {post:post.id,viewer:'person:maya',context:'feed',kind:'impression',at:now-100},
  {post:post.id,viewer:'person:maya',context:'feed',kind:'click',at:now-90},
  {post:post.id,viewer:'guest:old',context:'feed',kind:'impression',at:now-40*day},
  {post:post.id,viewer:'guest:old',context:'feed',kind:'click',at:now-40*day+1},
 ];
 const stats=postAnalytics(data,post,30,now);
 assert.equal(stats.views,12);
 assert.equal(stats.impressions,2);
 assert.equal(stats.opens,3);
 assert.equal(stats.uniqueReaders,3);
 assert.equal(stats.rate,1);
 assert.equal(stats.reads,3);
 assert.equal(stats.sources.find(source=>source.label==='For You')?.opens,1);
 assert.equal(stats.sources.find(source=>source.label==='Search')?.reads,1);
 assert.equal(stats.sources.find(source=>source.label==='Direct')?.impressions,0);
 assert.equal(stats.queries[0]?.query,'gardening');
 assert.equal(stats.recent.reduce((sum,dayRow)=>sum+dayRow.opens,0),2);
});

test('boost analytics include only the selected campaign and its result contexts',()=>{
 const data=structuredClone(seed),post=data.posts[0],now=1_800_000_000_000;
 data.engagement=[
  {post:post.id,viewer:'guest:one',context:'boost:campaign-a:feed',kind:'impression',at:now-1000,position:0},
  {post:post.id,viewer:'guest:one',context:'boost:campaign-a:feed',kind:'click',at:now-900,position:0},
  {post:post.id,viewer:'guest:two',context:'boost:campaign-b:feed',kind:'impression',at:now-800,position:0},
  {post:post.id,viewer:'guest:two',context:'boost:campaign-b:feed',kind:'click',at:now-700,position:0},
 ];
 const stats=postAnalytics(data,post,30,now,'campaign-a');
 assert.equal(stats.impressions,1);
 assert.equal(stats.opens,1);
});

test('Following traffic is counted and remains separate from recommendations',()=>{
 const data=structuredClone(seed),post=data.posts[0],now=Date.now();
 data.engagement=['impression','click','read'].map((kind,index)=>({post:post.id,viewer:'person:reader',context:'following',kind:kind as 'impression'|'click'|'read',at:now-100+index,position:0}));
 const stats=postAnalytics(data,post,30,now);
 assert.equal(stats.impressions,1);
 assert.equal(stats.resultClicks,1);
 assert.equal(stats.sources.find(source=>source.label==='Following')?.reads,1);
 assert.equal(stats.sources.find(source=>source.label==='For You')?.opens,0);
});
