import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,removePost,loadData,type Data} from '../../domain/model';
import {searchPosts} from './search';
import {recordEngagement,votePost,searchMultiplier,searchContext,personalizedFeed,interactionSignal,postSignals,readingThresholdMs} from './ranking';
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
  assert.ok(feed.slice(0,5).some(p=>p.author==='sam'));
  assert.ok(feed.findIndex(p=>p.id==='post11')>=5); // Do not force a weak unrelated discovery over useful posts.
  for(let i=2;i<feed.length-2;i++)assert.ok(!(feed[i].author===feed[i-1].author&&feed[i].author===feed[i-2].author));
  d.blocks.reader=['sam'];assert.ok(personalizedFeed(d,now).every(p=>p.author==='maya'));
});
test('saved content influences interests and dislike lowers the particular post',()=>{
  const d=fixture();d.posts=[{...d.posts[0],text:'repair woodworking workshop'},{...d.posts[1],text:'conference photography'},{id:'related',author:'eli',text:'woodworking workshop repair',topic:'',created:now}];
  d.saves.reader=['first'];assert.ok(personalizedFeed(d,now).findIndex(p=>p.id==='related')<personalizedFeed(d,now).findIndex(p=>p.id==='late'));
  d.saves.reader=[];d.dislikes={first:['reader']};assert.equal(personalizedFeed(d,now)[0].id,'late');
});
test('For You gently favors the content length a person likes and engages with',()=>{
  const d=fixture();
  d.posts=[
    {id:'source-short',author:'maya',text:'Short post.',topic:'',created:now},
    {id:'b-short',author:'sam',text:'A compact reflection.',topic:'',created:now},
    {id:'a-long',author:'eli',text:'A long reflection. '.repeat(90),topic:'',created:now},
  ];
  d.likes['source-short']=['reader'];
  let feed=personalizedFeed(d,now);
  assert.ok(feed.findIndex(post=>post.id==='b-short')<feed.findIndex(post=>post.id==='a-long'));
  d.likes={};
  d.replies=[{id:'long-reply',post:'a-long',author:'reader',text:'Useful information.',created:now}];
  feed=personalizedFeed(d,now);
  assert.ok(feed.findIndex(post=>post.id==='a-long')<feed.findIndex(post=>post.id==='b-short'));
  d.replies=[];
  d.engagement=[
    {post:'source-short',viewer:'person:reader',context:'feed',kind:'impression',at:now},
    {post:'source-short',viewer:'person:reader',context:'feed',kind:'click',at:now},
  ];
  feed=personalizedFeed(d,now);
  assert.ok(feed.findIndex(post=>post.id==='b-short')<feed.findIndex(post=>post.id==='a-long'));
  assert.equal(feed.length,3);
});
test('For You learns text and media combinations without removing other formats',()=>{
  const d=fixture();
  const image={id:'image',name:'photo.jpg',kind:'image' as const};
  const video={id:'video',name:'clip.mp4',kind:'video' as const};
  d.posts=[
    {id:'source',author:'maya',text:'A short post with a photo.',topic:'',created:now,attachments:[image]},
    {id:'preferred',author:'sam',text:'Another short post with a photo.',topic:'',created:now,attachments:[{...image,id:'photo-2'}]},
    {id:'text',author:'eli',text:'Just a short text post.',topic:'',created:now},
    {id:'video',author:'jordan',text:'A short video post.',topic:'',created:now,attachments:[video]},
  ];
  d.likes.source=['reader'];
  const feed=personalizedFeed(d,now);
  assert.ok(feed.findIndex(post=>post.id==='preferred')<feed.findIndex(post=>post.id==='text'));
  assert.ok(feed.some(post=>post.id==='text'));
  assert.ok(feed.some(post=>post.id==='video'));
  const disabled=personalizedFeed({...d,likes:{},settings:{reader:{personalizeInterests:false}}},now);
  const neutral=personalizedFeed({...d,likes:{}},now);
  assert.equal(disabled.findIndex(post=>post.id==='preferred')<disabled.findIndex(post=>post.id==='video'),neutral.findIndex(post=>post.id==='preferred')<neutral.findIndex(post=>post.id==='video'));
});
test('For You personalization stays per-person while sharing platform-wide ranking signals',()=>{
  const d=fixture();d.people.push({id:'second-reader',username:'second',name:'Second Reader',bio:'',color:'blue'});
  d.posts=[
    {id:'wood-source',author:'maya',text:'woodworking joinery furniture',topic:'',created:now},
    {id:'wood-related',author:'sam',text:'woodworking joinery furniture ideas',topic:'',created:now},
    {id:'photo-source',author:'eli',text:'photography portrait camera',topic:'',created:now},
    {id:'photo-related',author:'jordan',text:'photography portrait camera ideas',topic:'',created:now},
  ];
  d.likes['wood-source']=['reader'];
  d.likes['photo-source']=['second-reader'];
  const first=personalizedFeed({...d,current:'reader'},now);
  const second=personalizedFeed({...d,current:'second-reader'},now);
  assert.ok(first.findIndex(post=>post.id==='wood-related')<first.findIndex(post=>post.id==='photo-related'));
  assert.ok(second.findIndex(post=>post.id==='photo-related')<second.findIndex(post=>post.id==='wood-related'));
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
 d.replies=[{id:'a',post:'first',author:'reader',text:'Experience',created:now},{id:'b',post:'first',author:'sam',text:'Another response',created:now}];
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
  d.engagement=[];d.follows.reader=['maya'];d.posts[1].created=now-86400000;d.posts.find(p=>p.id==='related')!.text='conference architecture';
  const before=personalizedFeed(d,now).findIndex(p=>p.id==='late');d.likes.late=['maya'];
  assert.ok(personalizedFeed(d,now).findIndex(p=>p.id==='late')<before);
  d.follows.reader=[];d.likes={};d.posts.find(p=>p.id==='related')!.text='woodworking workshop repair';d=recordEngagement(d,{post:'first',viewer:'person:reader',context:'share',kind:'share',at:now});
  assert.ok(personalizedFeed(d,now).findIndex(p=>p.id==='related')<personalizedFeed(d,now).findIndex(p=>p.id==='late'));
});
test('replies and opening posts also teach For You topic interests',()=>{
  const d=fixture();d.posts=[
    {...d.posts[0],text:'woodworking workshop repair'},
    {...d.posts[1],text:'conference photography'},
    {id:'related',author:'eli',text:'woodworking workshop repair',topic:'',created:now},
  ];
  d.replies=[{id:'reply',post:'first',author:'reader',text:'I have tried this.',created:now}];
  assert.ok(personalizedFeed(d,now).findIndex(post=>post.id==='related')<personalizedFeed(d,now).findIndex(post=>post.id==='late'));
  d.replies=[];
  d.engagement=[
    {post:'first',viewer:'person:reader',context:'feed',kind:'impression',at:now},
    {post:'first',viewer:'person:reader',context:'feed',kind:'click',at:now},
  ];
  assert.ok(personalizedFeed(d,now).findIndex(post=>post.id==='related')<personalizedFeed(d,now).findIndex(post=>post.id==='late'));
});

test('reading threshold adapts to length, caps long text and accounts for quoted media',()=>{
  const p=fixture().posts[0];
  assert.equal(readingThresholdMs({...p,text:'Brief experience'}),8000);
  assert.ok(readingThresholdMs({...p,text:'words '.repeat(100)})>15000);
  assert.equal(readingThresholdMs({...p,text:'words '.repeat(1000)}),45000);
  assert.equal(readingThresholdMs({...p,text:'',attachments:[{id:'clip',name:'clip.mp4',kind:'video'}]}),15000);
  assert.ok(readingThresholdMs({...p,text:'Thoughts'}, {...p,text:'words '.repeat(200)})>20000);
});

test('a save, share and repost from the same person is one supporter; authors cannot boost themselves',()=>{
  const d=fixture(),p=d.posts[0];d.saves.reader=[p.id];
  const single=postSignals(d,p,'feed',now).commitment;
  d.reposts=[{id:'repost',post:p.id,user:'reader',created:now}];
  d.engagement=[{post:p.id,viewer:'person:reader',context:'share',kind:'share',at:now}];
  assert.equal(postSignals(d,p,'feed',now).commitment,single);
  d.saves.maya=[p.id];d.likes[p.id]=['maya'];d.reposts.push({id:'own',post:p.id,user:'maya',created:now});
  d.engagement.push({post:p.id,viewer:'person:maya',context:'share',kind:'share',at:now});
  assert.equal(postSignals(d,p,'feed',now).commitment,single);assert.equal(postSignals(d,p,'feed',now).votes,0);
  d.saves.sam=[p.id];assert.ok(postSignals(d,p,'feed',now).commitment>single);
});

test('qualified reading is stronger than clickbait and repeated visitors do not masquerade as a crowd',()=>{
  const d=fixture();
  const events=(post:string,viewer:string,at:number,read:boolean)=>['impression','click',...(read?['read']:[])].map(kind=>({post,viewer,context:'feed',kind:kind as 'impression'|'click'|'read',at,position:0}));
  d.engagement=Array.from({length:15},(_,i)=>events('first','guest:'+i,now,true)).flat();
  d.engagement.push(...Array.from({length:100},(_,i)=>events('late','guest:click'+i,now,false)).flat());
  assert.ok(interactionSignal(d,'first','feed',now)>interactionSignal(d,'late','feed',now));
  d.engagement=events('first','guest:one',now,true);const single=interactionSignal(d,'first','feed',now);
  for(let day=1;day<20;day++)d.engagement.push(...events('first','guest:one',now-day*86400000,true));
  assert.equal(interactionSignal(d,'first','feed',now),single);
  d.engagement=events('first','person:maya',now,true);assert.equal(interactionSignal(d,'first','feed',now),0);
});

test('orphan reading and future telemetry cannot manufacture qualified interest',()=>{
  const d=fixture();d.engagement=[{post:'first',viewer:'guest:one',context:'feed',kind:'impression',at:now},{post:'first',viewer:'guest:two',context:'feed',kind:'read',at:now}];
  const before=interactionSignal(d,'first','feed',now);
  d.engagement.push({post:'first',viewer:'guest:one',context:'feed',kind:'read',at:now+86400000});
  assert.equal(interactionSignal(d,'first','feed',now),before);
});

test('freshness matters less to timeless queries than explicitly current ones',()=>{
  const d=fixture(),p=d.posts[0];p.text='repair guide';
  const timeless=searchMultiplier(d,p,['repair'],'search:repair',now);
  const timely=searchMultiplier(d,p,['repair','latest'],'search:repair latest',now);
  // Hold opening coverage equal to isolate freshness.
  assert.ok(searchMultiplier(d,p,['latest'],'search:latest',now)-searchMultiplier(d,p,['unmatched'],'search:unmatched',now)>.019);
  assert.ok(timeless>1&&timely>1);
});

test('disliking a viewpoint does not suppress other posts about that topic',()=>{
  const d=fixture();d.posts=[{...d.posts[0],text:'woodworking repair workshop'},{...d.posts[1],text:'woodworking repair workshop'},{id:'else',author:'eli',text:'conference photography',topic:'',created:now}];
  d.saves.reader=['first'];d.dislikes={first:['reader']};
  assert.equal(personalizedFeed(d,now)[0].id,'late');
});

test('feed avoids redundant nearby copies and refresh fatigue favors similarly relevant unseen posts',()=>{
  const d=fixture();d.posts=[{...d.posts[0],text:'repair woodworking workshop'},{...d.posts[1],text:'repair woodworking workshop'},{id:'new',author:'eli',text:'conference photography',topic:'',created:now}];
  const feed=personalizedFeed(d,now);assert.notEqual(feed[1].text,feed[0].text);
  d.posts[2].text='repair woodworking workshop';d.engagement=[{post:'first',viewer:'person:reader',context:'feed',kind:'impression',at:now}];
  assert.notEqual(personalizedFeed(d,now)[0].id,'first');
});
