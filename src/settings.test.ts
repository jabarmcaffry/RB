import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,loadData,toggleRepost,type Data} from './model';
import {defaultSettings,getSettings,indexingDirective,updateSettings,clearFeedActivity,removeProfile,validSettings,containsMutedWords,filterMutedContent,canMentionUser,canReplyToPost,mentionsInText,notificationsEnabled} from './settings';
import {personalizedFeed} from './ranking';
function fixture():Data{const d=structuredClone(seed);d.people.push({id:'reader',name:'Reader',username:'reader',bio:'',color:'sage'});d.current='reader';return d;}
test('settings have backward-compatible defaults and isolated guest/profile preferences',()=>{
 let d=fixture();assert.deepEqual(getSettings(d),defaultSettings);
 assert.equal(getSettings(d).allowCrawling,true);assert.equal(indexingDirective(d,'reader'),undefined);
 assert.equal(getSettings(d).autoplayVideos,true);assert.equal(getSettings(d).mutedWords,'');
 assert.equal(getSettings({...d,activityRestricted:true}).autoplayVideos,true);
 assert.equal(getSettings({...d,autoplayRestricted:true,settings:{reader:{autoplayVideos:true}}}).autoplayVideos,false);
 assert.equal(getSettings(d).privateAccount,false);
 d=updateSettings(d,{theme:'dark',notifyReplies:false,autoplayVideos:true,mutedWords:'spoilers'});assert.equal(getSettings(d).theme,'dark');assert.equal(getSettings(d,'maya').theme,'system');
 assert.equal(getSettings(d,'reader').notifyReplies,false);
 assert.equal(getSettings(d,'reader').autoplayVideos,true);assert.equal(getSettings(d,'reader').mutedWords,'spoilers');
 d=updateSettings(d,{allowCrawling:false});assert.equal(indexingDirective(d,'reader'),'noindex, follow');assert.equal(indexingDirective(d,'maya'),undefined);
 d=updateSettings({...d,current:null},{readingSize:'large'});assert.equal(getSettings(d).readingSize,'large');assert.equal(getSettings(d,'reader').readingSize,'normal');
 assert.equal(validSettings({reader:{theme:'purple'}}),false);assert.equal(validSettings({reader:{notifyReplies:'yes'}}),false);assert.equal(validSettings({reader:{autoplayVideos:'yes'}}),false);assert.equal(validSettings({reader:{constructor:true}}),false);
 assert.equal(validSettings({reader:{postAudience:'followers',mutedWords:'spoilers',twoFactorAuth:true}}),true);
 let stored=JSON.stringify(d);Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});
 assert.equal(getSettings(loadData().data,'reader').theme,'dark');
 stored=JSON.stringify({...d,settings:{reader:{dataSaver:'yes'}}});assert.ok(loadData().warning);
});
test('muted words match whole words or phrases case-insensitively and ignore blank lines',()=>{
 assert.equal(containsMutedWords('SPOILERS ahead','\n spoilers \n'),true);
 assert.equal(containsMutedWords('That is a big phrase!','spoilers\nbig phrase'),true);
 assert.equal(containsMutedWords('Particularly artistic','art'),false);
 assert.equal(containsMutedWords('A ＳＰＯＩＬＥＲ','spoiler'),true);
 assert.equal(containsMutedWords('Anything at all',' \n '),false);
});
test('muted words hide matching posts, their quoted reposts, and matching replies only from visible content',()=>{
 const d=fixture(),original={id:'muted',author:'maya',text:'Spoilers inside',topic:'',created:1};
 d.posts=[original,{id:'quoted',author:'sam',text:'Worth discussing',quotedPost:original.id,topic:'',created:2},{id:'visible',author:'eli',text:'A book review',topic:'',created:3}];
 d.replies=[{id:'muted-reply',post:'visible',author:'sam',text:'More spoilers',created:4},{id:'visible-reply',post:'visible',author:'maya',text:'A detailed reply',created:5}];
 const filtered=filterMutedContent(d,'spoilers');
 assert.deepEqual(filtered.posts.map(post=>post.id),['visible']);
 assert.deepEqual(filtered.replies.map(reply=>reply.id),['visible-reply']);
 assert.equal(d.posts.length,3);assert.equal(d.replies.length,2);
 assert.equal(filterMutedContent(d,' \n '),d);
});
test('friends posts and legacy quotes require mutual follows',()=>{
 const d=fixture();
 d.posts=[{id:'followers',author:'maya',text:'Friends update',topic:'',created:1,audience:'followers'},{id:'quote',author:'sam',text:'A quote',topic:'',created:2,quotedPost:'followers'},{id:'public',author:'eli',text:'Public',topic:'',created:3}];
 d.follows.reader=['maya'];
 assert.deepEqual(filterMutedContent(d,'').posts.map(post=>post.id),['public']);
 d.follows.maya=['reader'];
 assert.deepEqual(filterMutedContent(d,'').posts.map(post=>post.id),['followers','quote','public']);
 assert.equal(indexingDirective(d,'maya',d.posts[0]),'noindex, follow');
 assert.deepEqual(filterMutedContent({...d,current:null},'').posts.map(post=>post.id),['public']);
 assert.deepEqual(filterMutedContent({...d,follows:{reader:[]}},'').posts.map(post=>post.id),['public']);
 assert.equal(toggleRepost(d,'followers',4,undefined,'repost'),d);
 const reposted=toggleRepost(updateSettings(d,{postAudience:'followers'}),'public',4,undefined,'repost');
 assert.equal(reposted.posts.find(post=>post.id==='repost')?.audience,'followers');
});
test('private accounts restrict public post audiences and search indexing until switched off',()=>{
 const d=fixture();d.settings={maya:{privateAccount:true}};
 d.posts=[{id:'maya-post',author:'maya',text:'Followers only',topic:'',created:1},{id:'reader-post',author:'reader',text:'My own post',topic:'',created:2}];
 assert.deepEqual(filterMutedContent({...d,current:null},'').posts.map(post=>post.id),['reader-post']);
 assert.equal(indexingDirective(d,'maya'),'noindex, follow');
 d.follows.reader=['maya'];
 assert.deepEqual(filterMutedContent(d,'').posts.map(post=>post.id),['maya-post','reader-post']);
 assert.equal(indexingDirective(updateSettings({...d,current:'maya'},{privateAccount:false}),'maya'),undefined);
});
test('reply and mention permissions use the account relationships and authored mentions',()=>{
 const d=fixture(),post={id:'post',author:'maya',text:'Thanks @reader',topic:'',created:1};
 d.follows.maya=['reader'];d.follows.reader=['maya'];
 assert.deepEqual(mentionsInText(d,'Hello @Maya and @reader!'),['maya','reader']);
 assert.equal(canReplyToPost(d,post,'eli'),true);
 d.settings={maya:{allowReplies:'following'}};
 assert.equal(canReplyToPost(d,post,'reader'),true);
 assert.equal(canReplyToPost(d,post,'eli'),false);
 d.settings.maya.allowReplies='mentioned';
 assert.equal(canReplyToPost(d,post,'reader'),true);
 assert.equal(canReplyToPost(d,post,'eli'),false);
 d.settings.reader={allowMentions:'following'};
 assert.equal(canMentionUser(d,'maya','reader'),true);
 assert.equal(canMentionUser(d,'eli','reader'),false);
 d.settings.reader.allowMentions='none';
 assert.equal(canMentionUser(d,'maya','reader'),false);
});
test('notification preferences independently enable and suppress their event categories',()=>{
 const d=fixture();d.settings={reader:{notifyLikes:false,notifyFollows:false}};
 assert.equal(notificationsEnabled(d,'reader','reply'),true);
 assert.equal(notificationsEnabled(d,'reader','like'),false);
 assert.equal(notificationsEnabled(d,'reader','follow'),false);
 assert.equal(notificationsEnabled(d,'reader','mention'),true);
});
test('turning off inferred interests keeps follows and discovery, without deleting explicit actions',()=>{
 const d=fixture(),now=Date.now();d.posts=[{id:'saved',author:'maya',text:'repair workshop',topic:'',created:now-7*86400000},{id:'related',author:'sam',text:'repair workshop',topic:'',created:now-86400000},{id:'unrelated',author:'eli',text:'conference photography',topic:'',created:now}];d.replies=[];d.saves.reader=['saved'];
 assert.equal(personalizedFeed(d,now)[0].id,'related');
 const disabled=updateSettings(d,{personalizeInterests:false});assert.notEqual(personalizedFeed(disabled,now)[0].id,'related');assert.deepEqual(disabled.saves.reader,['saved']);
 disabled.follows.reader=['sam'];assert.equal(personalizedFeed(disabled,now)[0].id,'related');
});
test('a legally restricted feed stays chronological regardless of followed accounts or past activity',()=>{
 const d=fixture(),now=Date.now();d.personalizationRestricted=true;
 d.posts=[{id:'old',author:'maya',text:'Older post',topic:'',created:now-86400000},{id:'new',author:'sam',text:'Newest post',topic:'',created:now}];
 d.follows.reader=['maya'];d.likes.old=['reader'];d.saves.reader=['old'];
 assert.deepEqual(personalizedFeed(d,now).map(p=>p.id),['new','old']);
 assert.equal(getSettings(d).autoplayVideos,true);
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
 const d=fixture(),original=d.posts[0].id;d.posts[0].viewDays={'person:reader':'2026-10-11','person:sam':'2026-10-11'};d.posts.push({id:'owned',author:'reader',text:'My post',topic:'',created:1},{id:'quote',author:'sam',text:'Another post',quotedPost:'owned',topic:'',created:2});
 d.replies.push({id:'own-reply',post:original,author:'reader',text:'Reply',created:1},{id:'on-owned',post:'owned',author:'sam',text:'Reply',created:2});
 d.likes={owned:['sam'],[original]:['reader','sam'],'own-reply':['sam']};d.dislikes={[original]:['reader']};d.saves={reader:[original],sam:['owned',original]};d.follows={reader:['sam'],sam:['reader','maya']};d.blocks={sam:['reader']};d.preferences={reader:'for-you',sam:'home'};d.settings={reader:{theme:'dark'},sam:{theme:'light'}};
 d.engagement=[{post:original,viewer:'person:reader',context:'feed',kind:'click',at:1},{post:original,viewer:'person:sam',context:'feed',kind:'click',at:1}];
 const removed=removeProfile(d,'reader');assert.equal(removed.current,null);assert.ok(!removed.posts.some(p=>p.id==='owned'));assert.ok(removed.posts.some(p=>p.id==='quote'));assert.ok(!removed.replies.some(r=>['own-reply','on-owned'].includes(r.id)));
 assert.deepEqual(removed.posts.find(p=>p.id===original)?.viewDays,{'person:sam':'2026-10-11'});assert.deepEqual(removed.likes[original],['sam']);assert.deepEqual(removed.saves.sam,[original]);assert.deepEqual(removed.follows.sam,['maya']);assert.equal(removed.settings?.reader,undefined);assert.equal(removed.settings?.sam.theme,'light');assert.equal(removed.engagement?.length,1);
 assert.equal(removeProfile(d,'maya'),d);assert.ok(d.posts.some(p=>p.id==='owned'));
});
