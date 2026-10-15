import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,loadData,type Data} from './model';
import {defaultSettings,getSettings,indexingDirective,updateSettings,clearFeedActivity,removeProfile,validSettings} from './settings';
import {personalizedFeed} from './ranking';
function fixture():Data{const d=structuredClone(seed);d.people.push({id:'reader',name:'Reader',username:'reader',bio:'',color:'sage'});d.current='reader';return d;}
test('settings have backward-compatible defaults and isolated guest/profile preferences',()=>{
 let d=fixture();assert.deepEqual(getSettings(d),defaultSettings);
 assert.equal(getSettings(d).allowCrawling,true);assert.equal(indexingDirective(d,'reader'),undefined);
 d=updateSettings(d,{theme:'dark',notifyReplies:false,postAudience:'followers',mutedWords:'spoilers'});assert.equal(getSettings(d).theme,'dark');assert.equal(getSettings(d,'maya').theme,'system');
 assert.equal(getSettings(d,'reader').notifyReplies,false);
 assert.equal(getSettings(d).postAudience,'followers');assert.equal(getSettings(d).mutedWords,'spoilers');
 d=updateSettings(d,{allowCrawling:false});assert.equal(indexingDirective(d,'reader'),'noindex, follow');assert.equal(indexingDirective(d,'maya'),undefined);
 d=updateSettings({...d,current:null},{readingSize:'large'});assert.equal(getSettings(d).readingSize,'large');assert.equal(getSettings(d,'reader').readingSize,'normal');
 assert.equal(validSettings({reader:{theme:'purple'}}),false);assert.equal(validSettings({reader:{notifyReplies:'yes'}}),false);assert.equal(validSettings({reader:{constructor:true}}),false);
 let stored=JSON.stringify(d);Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});
 assert.equal(getSettings(loadData().data,'reader').theme,'dark');
 stored=JSON.stringify({...d,settings:{reader:{dataSaver:'yes'}}});assert.ok(loadData().warning);
});
test('turning off inferred interests keeps follows and discovery, without deleting explicit actions',()=>{
 const d=fixture(),now=Date.now();d.posts=[{id:'saved',author:'maya',text:'repair workshop',topic:'',created:now-7*86400000},{id:'related',author:'sam',text:'repair workshop',topic:'',created:now-86400000},{id:'unrelated',author:'eli',text:'conference photography',topic:'',created:now}];d.replies=[];d.saves.reader=['saved'];
 assert.equal(personalizedFeed(d,now)[0].id,'related');
 const disabled=updateSettings(d,{personalizeInterests:false});assert.notEqual(personalizedFeed(disabled,now)[0].id,'related');assert.deepEqual(disabled.saves.reader,['saved']);
 disabled.follows.reader=['sam'];assert.equal(personalizedFeed(disabled,now)[0].id,'related');
});
test('recommendations use activity without exposing a separate reading preference',()=>{
 const d=fixture(),now=Date.now();d.posts=[{id:'read',author:'maya',text:'repair workshop',topic:'',created:now-7*86400000},{id:'related',author:'sam',text:'repair workshop',topic:'',created:now-86400000},{id:'unrelated',author:'eli',text:'conference photography',topic:'',created:now}];d.replies=[];
 d.engagement=[{post:'read',viewer:'person:reader',context:'direct',kind:'read',at:now},{post:'read',viewer:'person:maya',context:'direct',kind:'read',at:now},{post:'read',viewer:'person:reader',context:'share',kind:'share',at:now}];
 d.likes={};d.engagement=d.engagement.filter(e=>e.kind==='read'&&e.viewer==='person:reader');
 assert.equal(personalizedFeed(d,now)[0].id,'related');
 const legacy=JSON.parse(JSON.stringify({...d,settings:{reader:{useReadingHistory:false}}})) as Data;
 assert.equal(validSettings(legacy.settings),true);
 assert.equal(Object.prototype.hasOwnProperty.call(getSettings(legacy),'useReadingHistory'),false);
 assert.equal(personalizedFeed(legacy,now)[0].id,'related');
 const updated=updateSettings(legacy,{theme:'dark'});
 assert.equal(Object.prototype.hasOwnProperty.call(updated.settings?.reader||{},'useReadingHistory'),false);
});
test('resetting activity-based feed signals clears only the current profile telemetry',()=>{
 const d=fixture(),now=Date.now();d.engagement=[
  {post:'read',viewer:'person:reader',context:'feed',kind:'impression',at:now},
  {post:'read',viewer:'person:reader',context:'feed',kind:'click',at:now},
  {post:'read',viewer:'person:reader',context:'feed',kind:'read',at:now},
  {post:'read',viewer:'person:maya',context:'feed',kind:'share',at:now},
 ];
 d.likes.read=['reader'];d.saves.reader=['read'];d.follows.reader=['maya'];
 const cleared=clearFeedActivity(d);
 assert.deepEqual(cleared.engagement,[d.engagement[3]]);
 assert.deepEqual(cleared.likes,d.likes);assert.deepEqual(cleared.saves,d.saves);assert.deepEqual(cleared.follows,d.follows);
 const signedOut={...d,current:null};assert.equal(clearFeedActivity(signedOut),signedOut);
});
test('profile deletion removes owned content and interactions while preserving other profiles and quoted posts',()=>{
 const d=fixture(),original=d.posts[0].id;d.posts[0].viewDays={'person:reader':'2026-10-11','person:sam':'2026-10-11'};d.posts.push({id:'owned',author:'reader',text:'My post',topic:'',created:1},{id:'quote',author:'sam',text:'Another perspective',quotedPost:'owned',topic:'',created:2});
 d.replies.push({id:'own-reply',post:original,author:'reader',text:'Reply',created:1},{id:'on-owned',post:'owned',author:'sam',text:'Reply',created:2});
 d.likes={owned:['sam'],[original]:['reader','sam'],'own-reply':['sam']};d.dislikes={[original]:['reader']};d.saves={reader:[original],sam:['owned',original]};d.follows={reader:['sam'],sam:['reader','maya']};d.blocks={sam:['reader']};d.preferences={reader:'for-you',sam:'home'};d.settings={reader:{theme:'dark'},sam:{theme:'light'}};
 d.engagement=[{post:original,viewer:'person:reader',context:'feed',kind:'click',at:1},{post:original,viewer:'person:sam',context:'feed',kind:'click',at:1}];
 const removed=removeProfile(d,'reader');assert.equal(removed.current,null);assert.ok(!removed.posts.some(p=>p.id==='owned'));assert.ok(removed.posts.some(p=>p.id==='quote'));assert.ok(!removed.replies.some(r=>['own-reply','on-owned'].includes(r.id)));
 assert.deepEqual(removed.posts.find(p=>p.id===original)?.viewDays,{'person:sam':'2026-10-11'});assert.deepEqual(removed.likes[original],['sam']);assert.deepEqual(removed.saves.sam,[original]);assert.deepEqual(removed.follows.sam,['maya']);assert.equal(removed.settings?.reader,undefined);assert.equal(removed.settings?.sam.theme,'light');assert.equal(removed.engagement?.length,1);
 assert.equal(removeProfile(d,'maya'),d);assert.ok(d.posts.some(p=>p.id==='owned'));
});
