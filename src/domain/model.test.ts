import test from 'node:test';
import { buildSearchIndex, chooseSurpriseCandidate, searchPreviewGroups, searchPreviewTarget, surpriseCandidates, searchPosts } from '../features/discovery/search';
import { routeHref, readRoute, guestSearchHref } from '../shared/routing/navigation';
import assert from 'node:assert/strict';
import { normalizeDraft, postGroups, previewGroups, blocksSummary, attachmentsOf, feedEntries, directReplies, replyDescendantCount, replyThreadRoot, toggleRepost, loadData, removePost, recordPostView, seed, STORAGE_KEY, toggle, requestFollow, resolveFollowRequest, toggleFollow } from './model';
import {filterMutedContent,removeProfile} from './settings';

test('a server-approved original stays reachable after its audience is narrowed, local-only posts are still filtered',()=>{
  const d=structuredClone(seed);
  d.people.push({id:'viewer',name:'Viewer',username:'viewer',bio:'',color:'sage'});
  d.current='viewer';
  d.follows={...d.follows,viewer:['maya']};
  d.posts=[
    {id:'server-original',author:'maya',text:'Was public, now friends only',topic:'',created:1,audience:'followers',serverBacked:true},
    {id:'local-original',author:'maya',text:'Friends only, not approved for this viewer',topic:'',created:2,audience:'followers'},
  ];
  const visible=filterMutedContent(d,'').posts.map(post=>post.id);
  assert.deepEqual(visible,['server-original']);
});

test('private follow requests hide posts until approved and can be declined or cancelled',()=>{
  let d=structuredClone(seed);
  d.people.push({id:'requester',name:'Requester',username:'requester',bio:'',color:'sage'});
  d.current='requester';
  d.settings={maya:{privateAccount:true}};
  d.posts=[{id:'private-post',author:'maya',text:'Only approved followers',topic:'',created:1}];
  d=requestFollow(d,'requester','maya',10);
  assert.deepEqual(d.followRequests,[{requester:'requester',recipient:'maya',created:10}]);
  assert.deepEqual(filterMutedContent(d,'').posts,[]);
  const declined=resolveFollowRequest(d,'maya','requester',false);
  assert.deepEqual(declined.followRequests,[]);
  assert.deepEqual(declined.follows.requester||[],[]);
  assert.deepEqual(filterMutedContent(declined,'').posts,[]);
  d=requestFollow(d,'requester','maya',20);
  const approved=resolveFollowRequest(d,'maya','requester',true);
  assert.deepEqual(approved.followRequests,[]);
  assert.ok(approved.follows.requester.includes('maya'));
  assert.deepEqual(filterMutedContent(approved,'').posts.map(post=>post.id),['private-post']);
  d=requestFollow(d,'requester','maya',30);
  assert.deepEqual(toggleFollow(d,'requester','maya').followRequests,[]);
});

test('blocked accounts cannot request or approve follows and profile removal clears requests',()=>{
  let d=structuredClone(seed);
  d.people.push({id:'requester',name:'Requester',username:'requester',bio:'',color:'sage'});
  d.settings={maya:{privateAccount:true}};
  d.blocks.maya=['requester'];
  assert.equal(requestFollow(d,'requester','maya'),d);
  d.blocks.maya=[];
  d=requestFollow(d,'requester','maya',1);
  d.blocks.maya=['requester'];
  assert.deepEqual(resolveFollowRequest(d,'maya','requester',true).follows.maya||[],[]);
  assert.deepEqual(resolveFollowRequest(d,'maya','requester',true).followRequests,[]);
  d=requestFollow(d,'requester','maya',2);
  assert.deepEqual(removeProfile(d,'requester').followRequests,[]);
});

test('search finds words anywhere in conversation bodies',()=>{
  assert.ok(searchPosts(seed,'Is university worth the money?').some(p=>p.author==='alex'));
  assert.equal(searchPosts(seed,'pottery')[0]?.topic,'Creativity');
  assert.equal(searchPosts(seed,'quantum zebras').length,0);
  assert.equal(searchPosts(seed,'   ').length,0);
});
test('search indexes and matches common words',()=>{
  const d=structuredClone(seed);
  d.posts=[{...seed.posts[0],id:'common-word',text:'What matters is how you begin.'}];
  assert.deepEqual(searchPosts(d,'what').map(post=>post.id),['common-word']);
});
test('blocked authors are excluded without follower-based ranking',()=>{
  const d=structuredClone(seed);d.current='local';d.blocks.local=['alex'];
  assert.ok(!searchPosts(d,'college').some(p=>p.author==='alex'));
  d.blocks.local=[];
  const before=searchPosts(d,'college').map(p=>p.id);d.follows.local=['jordan'];
  assert.deepEqual(searchPosts(d,'college').map(p=>p.id),before);
});
test('short paragraphs both remain in the opening window regardless of line breaks',()=>{
  const d=structuredClone(seed);
  d.posts=[
    {id:'earlier',author:'alex',text:'Pottery\n\nA relaxing hobby.',topic:'',created:1},
    {id:'later',author:'sam',text:'A relaxing hobby.\n\nPottery',topic:'',created:2}
  ];
  assert.deepEqual(searchPosts(d,'pottery').map(p=>p.id),['later','earlier']);
});
test('likes and saves toggle without duplicates or mutating previous data',()=>{
  const original={post:['alice']};const liked=toggle(original,'post','bob');
  assert.deepEqual(liked.post,['alice','bob']);assert.deepEqual(original.post,['alice']);
  assert.deepEqual(toggle(liked,'post','bob').post,['alice']);
});
test('reply threads resolve to their root so replies never nest deeper than one level',()=>{
  const replies=[
    {id:'root',post:'post',author:'alex',text:'Root',created:1},
    {id:'child',post:'post',author:'maya',text:'Child',created:2,parent:'root'},
    {id:'grandchild',post:'post',author:'sam',text:'Grandchild',created:3,parent:'child'},
    {id:'other-post-reply',post:'other',author:'eli',text:'Other',created:4}
  ];
  assert.equal(replyThreadRoot(replies,'root'),'root');
  assert.equal(replyThreadRoot(replies,'child'),'root');
  assert.equal(replyThreadRoot(replies,'grandchild'),'root');
  assert.equal(replyThreadRoot(replies,'other-post-reply'),'other-post-reply');
  assert.equal(replyThreadRoot(replies,'missing'),undefined);
});
test('reply descendant counts include every nested level without crossing posts or looping',()=>{
  const replies=[
    {id:'root',post:'post',author:'alex',text:'Root',created:1},
    {id:'child',post:'post',author:'maya',text:'Child',created:2,parent:'root'},
    {id:'grandchild',post:'post',author:'sam',text:'Grandchild',created:3,parent:'child'},
    {id:'great-grandchild',post:'post',author:'eli',text:'Great-grandchild',created:4,parent:'grandchild'},
    {id:'other-child',post:'other',author:'eli',text:'Other post',created:5,parent:'root'},
    {id:'loop-a',post:'post',author:'maya',text:'Cycle A',created:6,parent:'loop-b'},
    {id:'loop-b',post:'post',author:'alex',text:'Cycle B',created:7,parent:'loop-a'}
  ];
  assert.equal(replyDescendantCount(replies,'root'),3);
  assert.equal(replyDescendantCount(replies,'child'),2);
  assert.equal(replyDescendantCount(replies,'loop-a'),1);
  assert.equal(replyDescendantCount(replies,'missing'),0);
});
test('deleting a post removes replies, likes, saves and notifications',()=>{
  const d=structuredClone(seed);const college=d.posts.find(p=>p.author==='alex')!.id;const slower=d.posts.find(p=>p.topic==='Everyday life'&&p.author==='maya')!.id;
  d.likes={[college]:['x'],r3:['x'],[slower]:['x']};d.saves={x:[college,slower]};
  d.notices=[{id:'n',user:'x',actor:'alex',post:college,text:'Reply',read:false,created:1}];
  const result=removePost(d,college);
  assert.ok(!result.posts.some(p=>p.id===college));assert.ok(!result.replies.some(r=>r.post===college));
  assert.deepEqual(result.saves.x,[slower]);assert.deepEqual(result.likes,{[slower]:['x']});assert.equal(result.notices.length,0);
  assert.ok(d.posts.some(p=>p.id===college));
});
test('storage restores valid data and rejects damaged or incomplete data',()=>{
  let stored:string|null=null;
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>key===STORAGE_KEY?stored:null}});
  assert.equal(loadData().warning,undefined);
  const d=structuredClone(seed);d.people.push({id:'local',username:'tester',name:'Test Person',bio:'hello',color:'sage'});d.current='local';
  d.preferences={local:'following'};
  stored=JSON.stringify(d);assert.equal(loadData().data.current,'local');assert.equal(loadData().data.preferences?.local,'for-you');
  const withoutPreferences={...d};delete withoutPreferences.preferences;
  stored=JSON.stringify(withoutPreferences);assert.deepEqual(loadData().data.preferences,{});
  const oldData=structuredClone(seed),friendPost=oldData.posts.find(p=>p.author==='eli')!;friendPost.id='friends';
  stored=JSON.stringify(oldData);assert.ok(loadData().data.posts.some(post=>post.id==='friends'));
  stored=JSON.stringify({...d,preferences:{local:'unknown'}});assert.ok(loadData().warning);
  stored=JSON.stringify({...seed,reposts:[{user:'sam',post:seed.posts[0].id,created:123}]});assert.ok(loadData().warning);
  stored='{broken';assert.ok(loadData().warning);assert.equal(stored,'{broken');
  stored=JSON.stringify({...seed,likes:{post:1}});assert.ok(loadData().warning);
});


test('new, edited and deleted body text updates the index without topic metadata',()=>{
  const d=structuredClone(seed);
  d.posts=[{id:'new',author:'alex',text:'Orbital gardening with café planters',topic:'Legacy category',created:100}];
  assert.equal(searchPosts(d,'orbital gardening',buildSearchIndex(d.posts))[0]?.id,'new');
  assert.equal(searchPosts(d,'CAFE')[0]?.id,'new');
  assert.deepEqual(searchPosts(d,'Legacy category'),[]);
  d.posts=d.posts.map(p=>({...p,text:'Underwater greenhouses'}));
  assert.deepEqual(searchPosts(d,'orbital',buildSearchIndex(d.posts)),[]);
  assert.equal(searchPosts(d,'greenhouses',buildSearchIndex(d.posts))[0]?.id,'new');
  d.posts=[];
  assert.deepEqual(searchPosts(d,'greenhouses',buildSearchIndex(d.posts)),[]);
  assert.deepEqual(searchPosts(d,'???'),[]);
});

test('search previews select matching text and its adjacent media pairs',()=>{
  const image=(id:string)=>({type:'media' as const,attachments:[{id,name:`${id}.png`,kind:'image' as const}]});
  const text=(value:string)=>({type:'text' as const,text:value});
  const groups=[text('Text A'),image('a'),text('Text B'),image('b'),text('Text C'),image('c'),text('Text D')];
  assert.equal(searchPreviewTarget(groups,'text c'),groups[4]);
  assert.deepEqual(searchPreviewGroups(groups,'text c'),[text('Text C'),image('c'),text('Text D')]);
  assert.deepEqual(searchPreviewGroups(groups,'text b'),[text('Text B'),image('b'),text('Text C')]);
  const endsWithMedia=[text('Text A'),image('a'),text('Text B'),image('b')];
  assert.deepEqual(searchPreviewGroups(endsWithMedia,'text b'),[text('Text B'),image('b')]);
  const leading=[image('a'),text('Text A'),image('b'),text('Text B'),image('c')];
  assert.deepEqual(searchPreviewGroups(leading,'text a'),[image('a'),text('Text A')]);
  assert.deepEqual(searchPreviewGroups(leading,'text b'),[image('b'),text('Text B')]);
  const endsWithText=[image('a'),text('Text A'),image('b'),text('Text B')];
  assert.deepEqual(searchPreviewGroups(endsWithText,'text b'),[image('b'),text('Text B')]);
  for(const preview of [
    searchPreviewGroups(groups,'text c'),
    searchPreviewGroups(endsWithMedia,'text b'),
    searchPreviewGroups(leading,'text b'),
    searchPreviewGroups(endsWithText,'text b'),
  ])assert.ok(preview.filter(group=>group.type==='media').length<=1);
});

test('ranking prioritizes query coverage and useful relevance over recency and repetition',()=>{
  const d=structuredClone(seed);
  d.posts=[
    {id:'precise',author:'alex',text:'orbital gardening',topic:'',created:1},
    {id:'partial',author:'sam',text:'orbital',topic:'',created:1000},
    {id:'spam',author:'eli',text:'orbital '.repeat(100)+'gardening',topic:'',created:1000},
    {id:'reversed',author:'maya',text:'gardening orbital',topic:'',created:1000}
  ];
  assert.equal(searchPosts(d,'orbital gardening')[0].id,'precise');
  assert.equal(searchPosts(d,'orbital gardening').at(-1)?.id,'partial');
  assert.deepEqual(searchPosts(d,'orbital orbital').map(p=>p.id),searchPosts(d,'orbital').map(p=>p.id));
});

test('surprise candidates come from visible post openings and deduplicate repeated authors',()=>{
  const d=structuredClone(seed);d.current='local';d.blocks.local=['alex'];
  const question='What small habit made your mornings better?';
  d.posts=[{id:'new',author:'sam',text:question,topic:'Old category',created:2},{id:'repeat',author:'sam',text:`${question} ${question}`,topic:'',created:2},{id:'other',author:'eli',text:question,topic:'',created:2},{id:'blocked',author:'alex',text:'What is your favorite volcano?',topic:'Education',created:1}];
  const choices=surpriseCandidates(d);
  assert.deepEqual(choices,[question]);
  assert.deepEqual(surpriseCandidates(d,question),[]);
  assert.equal(searchPosts(d,choices[0]).length,3);
  assert.equal(chooseSurpriseCandidate(d,choices,()=>.5),question);
  d.posts=[];assert.deepEqual(surpriseCandidates(d),[]);
});
test('surprise weighting favors questions shared by distinct authors',()=>{
  const d=structuredClone(seed);d.posts=[
    {id:'solo',author:'maya',text:'What should I cook this weekend?',topic:'',created:100},
    {id:'shared-a',author:'sam',text:'Where can I find a quiet reading spot?',topic:'',created:100},
    {id:'shared-b',author:'eli',text:'Where can I find a quiet reading spot?',topic:'',created:100},
  ];
  const choices=surpriseCandidates(d);
  assert.equal(chooseSurpriseCandidate(d,choices,()=>.5,100),'Where can I find a quiet reading spot?');
});
test('Surprise Me uses an opening statement or question and ignores later lines',()=>{
  const d=structuredClone(seed);
  d.posts=[
    {id:'statement',author:'maya',text:'Climate Change and Its Effects\nA detailed explanation follows here.',topic:'',created:100},
    {id:'question',author:'sam',text:'What makes a neighborhood feel welcoming?\nMore details follow on the next line.',topic:'',created:100},
    {id:'duplicate',author:'eli',text:'Climate Change and Its Effects\nA different explanation follows.',topic:'',created:100},
  ];
  const choices=surpriseCandidates(d);
  assert.deepEqual(choices,['Climate Change and Its Effects','What makes a neighborhood feel welcoming?']);
  assert.equal(chooseSurpriseCandidate(d,choices,()=>0,100),choices[0]);
  assert.deepEqual(surpriseCandidates(d,choices[0]),[choices[1]]);
});

test('new post URLs use the known author before the post state commits',()=>{
  const d=structuredClone(seed);
  assert.equal(routeHref(d,{page:'post',value:'ab123456XY',username:'new_author'}),'/@new_author/p/ab123456XY');
  assert.equal(routeHref(d,{page:'post',value:'missing'}),'/');
  const post=d.posts[0];
  post.shortId='K9Xm2pQ7L4';
  assert.equal(routeHref(d,{page:'post',value:post.id,username:'unknown'}),'/@maya/p/K9Xm2pQ7L4/what-daily-habit-has-had-the-greatest-impact-on-your-routine');
  assert.equal(routeHref(d,{page:'post',value:'slower'}),'/');
});


test('every default tab uses root while explicit tab URLs remain available',()=>{
  const d=structuredClone(seed);
  const at=(pathname:string,search='')=>readRoute(d,{pathname,search,hash:''});
  assert.equal(routeHref(d,{page:'home',value:''}),'/');
  assert.equal(at('/').page,'home');
  const guestSearch=guestSearchHref(d,{pathname:'/',search:'?waitlist=1',hash:''});
  assert.equal(guestSearch,'/search');
  d.current='local';
  assert.equal(at('/').page,'for-you');
  assert.equal(at(guestSearch!).page,'home');
  assert.equal(guestSearchHref(d,{pathname:'/',search:'',hash:''}),null);
  const paths={home:'/search','for-you':'/for-you'};
  for(const selected of ['home','for-you'] as const){
    d.preferences={local:selected};
    assert.equal(at('/').page,selected);
    for(const tab of ['home','for-you'] as const){
      assert.equal(routeHref(d,{page:tab,value:''}),tab===selected?'/':paths[tab]);
      assert.equal(at(paths[tab]).page,tab);
    }
    assert.equal(at('/following').page,'following');
    assert.equal(routeHref(d,{page:'following',value:''}),'/following');
    assert.deepEqual(at('/search','?q=orbital%20gardening'),{page:'search',value:'orbital gardening'});
  }
});

test('the Following filter is remembered per account when the feed is the default page',()=>{
  const data=structuredClone(seed);data.current='maya';data.preferences={maya:'for-you',alex:'for-you'};
  data.settings={maya:{followingFeed:true},alex:{followingFeed:false}};
  assert.equal(readRoute(data,{pathname:'/',search:'',hash:''}).page,'following');
  assert.equal(routeHref(data,{page:'following',value:''}),'/');
  data.current='alex';
  assert.equal(readRoute(data,{pathname:'/',search:'',hash:''}).page,'for-you');
});


test('a repost without a comment cannot be reposted again, but one with a comment can',()=>{
  const d=structuredClone(seed);d.current='sam';const original=d.posts[0];
  const plain=toggleRepost(d,original.id,100,'','plain-repost');
  d.current='alex';
  const blocked=toggleRepost({...plain,current:'alex'},'plain-repost',101,'','second');
  assert.ok(!blocked.posts.some(p=>p.id==='second'));
  const withComment=toggleRepost(d,original.id,102,'Take','comment-repost');
  const allowed=toggleRepost({...withComment,current:'alex'},'comment-repost',103,'','third');
  assert.ok(allowed.posts.some(p=>p.id==='third'));
});

test('reposts are independent posts with their own URLs and engagement',()=>{
  const d=structuredClone(seed);d.current='sam';const original=d.posts[0];
  const added=toggleRepost(d,original.id,123,'  My take  ','repost-id');
  const repost=added.posts.find(p=>p.id==='repost-id')!;
  repost.shortId='cD3456efGH';
  assert.equal(repost.author,'sam');assert.equal(repost.text,'My take');assert.equal(repost.quotedPost,original.id);
  assert.equal(routeHref(added,{page:'post',value:repost.id}),'/@sam/p/cD3456efGH/my-take');
  assert.ok(feedEntries(added).some(e=>e.post.id===original.id));
  assert.ok(feedEntries(added).some(e=>e.post.id===repost.id));
  added.likes[repost.id]=['alex'];added.saves.alex=[repost.id,original.id];
  added.replies.push({id:'repost-reply',post:repost.id,author:'alex',text:'Reply to reposter',created:124});
  const removed=toggleRepost(added,original.id);
  assert.ok(removed.posts.some(p=>p.id===original.id));assert.ok(!removed.posts.some(p=>p.id===repost.id));
  assert.ok(!removed.replies.some(r=>r.id==='repost-reply'));assert.equal(removed.likes[repost.id],undefined);
  assert.deepEqual(removed.saves.alex,[original.id]);
  const originalRemoved=removePost(added,original.id);
  assert.ok(originalRemoved.posts.some(p=>p.id===repost.id));assert.ok(originalRemoved.replies.some(r=>r.id==='repost-reply'));
  const guest={...d,current:null};assert.equal(toggleRepost(guest,original.id),guest);
  assert.equal(toggleRepost(d,'missing'),d);
});

test('multiple reposters stay separate in feeds with follow and block filtering',()=>{
  const d=structuredClone(seed);d.current='eli';const original=d.posts[0];
  let added=toggleRepost(d,original.id,123,undefined,'eli-repost');
  added=toggleRepost({...added,current:'sam'},original.id,124,'Second take','sam-repost');
  added.current='alex';added.follows.alex=['eli'];
  assert.deepEqual(feedEntries(added,true).filter(e=>e.post.quotedPost).map(e=>e.post.id),['eli-repost']);
  added.follows.alex.push('sam','maya');
  assert.ok(feedEntries(added,true).some(e=>e.post.id==='sam-repost'));
  assert.ok(feedEntries(added,true).some(e=>e.post.id===original.id));
  added.blocks.alex=['eli'];assert.ok(!feedEntries(added).some(e=>e.post.id==='eli-repost'));
  assert.ok(feedEntries(added).some(e=>e.post.id==='sam-repost'));
  added.blocks.sam=['maya'];assert.equal(toggleRepost({...d,current:'sam',blocks:added.blocks},original.id).posts.length,d.posts.length);
});

test('views count per post without mutating or sharing original and repost counts',()=>{
  const d=structuredClone(seed);const original=d.posts[0];
  const first=recordPostView(d,original.id,'person:sam',Date.UTC(2026,9,11));
  assert.equal(first.posts.find(p=>p.id===original.id)?.views,1);
  assert.equal(original.views,undefined);
  assert.equal(recordPostView(first,original.id,'person:sam',Date.UTC(2026,9,11)).posts.find(p=>p.id===original.id)?.views,1);
  const reposted=toggleRepost({...first,current:'sam'},original.id,123,undefined,'view-repost');
  const viewed=recordPostView(reposted,'view-repost','person:sam',Date.UTC(2026,9,11));
  assert.equal(viewed.posts.find(p=>p.id==='view-repost')?.views,1);
  assert.equal(viewed.posts.find(p=>p.id===original.id)?.views,1);
  assert.equal(recordPostView(d,'missing','guest:test'),d);
  let stored=JSON.stringify(viewed);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});
  assert.equal(loadData().data.posts.find(p=>p.id==='view-repost')?.views,1);
  stored=JSON.stringify({...d,posts:[{...original,views:-1}]});assert.ok(loadData().warning);
});

test('daily views distinguish viewers and guests and reset on the next UTC day',()=>{
  const d=structuredClone(seed),id=d.posts[0].id,today=Date.UTC(2026,9,11,23,59);
  const first=recordPostView(d,id,'person:sam',today);
  assert.equal(recordPostView(first,id,'person:sam',today),first);
  const other=recordPostView(first,id,'person:maya',today);
  const guest=recordPostView(other,id,'guest:browser-one',today);
  assert.equal(guest.posts[0].views,3);
  assert.equal(recordPostView(guest,id,'guest:browser-one',today),guest);
  const tomorrow=recordPostView(guest,id,'person:sam',Date.UTC(2026,9,12));
  assert.equal(tomorrow.posts[0].views,4);
  assert.deepEqual(tomorrow.posts[0].viewDays,{'person:sam':'2026-10-12'});
  let stored=JSON.stringify(guest);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});
  const restored=loadData().data;
  assert.equal(recordPostView(restored,id,'guest:browser-one',today),restored);
  stored=JSON.stringify({...d,posts:[{...d.posts[0],viewDays:{guest:123}}]});
  assert.ok(loadData().warning);
});

test('post galleries persist and obsolete single-attachment data is rejected',()=>{
  const d=structuredClone(seed);const gallery=[{id:'photo',name:'photo.jpg',kind:'image' as const},{id:'clip',name:'walk.mp4',kind:'video' as const}];
  d.posts[0]={...d.posts[0],attachments:gallery};
  let stored=JSON.stringify(d);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});
  const restored=loadData().data.posts[0];
  assert.deepEqual(attachmentsOf(restored),gallery);
  const singleAttachment=JSON.parse(JSON.stringify(d));singleAttachment.posts[0].attachment=gallery[0];delete singleAttachment.posts[0].attachments;
  stored=JSON.stringify(singleAttachment);assert.ok(loadData().warning);
  stored=JSON.stringify(d);
  stored=JSON.stringify({...d,posts:[{...d.posts[0],attachments:[]}]});
  assert.ok(loadData().warning);
  stored=JSON.stringify({...d,posts:[{...d.posts[0],attachments:[{id:'bad',name:'bad.bin',kind:'file'}]}]});
  assert.ok(loadData().warning);
});
test('direct replies list only the children of one reply, oldest first, on the same post',()=>{
  const replies=[
    {id:'root',post:'post',author:'jordan',text:'Worth it?',created:1},
    {id:'late',post:'post',author:'kim',text:'Late',parent:'root',created:9},
    {id:'early',post:'post',author:'john',text:'Early',parent:'root',created:2},
    {id:'deep',post:'post',author:'jabar',text:'Deeper',parent:'early',created:3},
    {id:'elsewhere',post:'other',author:'kim',text:'Other post',parent:'root',created:4}
  ];
  assert.deepEqual(directReplies(replies,'root').map(r=>r.id),['early','late']);
  assert.deepEqual(directReplies(replies,'early').map(r=>r.id),['deep']);
  assert.deepEqual(directReplies(replies,'deep'),[]);
  assert.deepEqual(directReplies(replies,'missing'),[]);
});

test('post previews follow the text and image group rules',()=>{
  const img=(id:string)=>({type:'media' as const,attachment:{id,name:id,kind:'image' as const}});
  const txt=(text:string)=>({type:'text' as const,text});
  const shape=(blocks:any[])=>previewGroups(postGroups({text:'',blocks})).map(g=>g.type==='text'?'T':'I'+(g as any).attachments.length).join('>');
  assert.equal(shape([txt('a'),img('1'),txt('b')]),'T>I1>T');
  assert.equal(shape([img('1'),txt('a')]),'I1>T');
  assert.equal(shape([txt('a'),img('1')]),'T>I1');
  assert.equal(shape([img('1'),txt('a'),img('2')]),'I1>T');
  assert.equal(shape([txt('a'),img('1'),txt('b'),img('2'),txt('c')]),'T>I1>T');
  // consecutive images are one group and never trigger the cutoff by themselves
  assert.equal(shape([img('1'),img('2'),img('3'),txt('a')]),'I3>T');
  assert.equal(shape([txt('a'),img('1'),img('2'),img('3')]),'T>I3');
  assert.equal(shape([img('1'),img('2'),txt('a'),img('3')]),'I2>T');
  // adjacent text merges, empty text is dropped, a text-only post stays one group
  assert.equal(shape([txt('a'),txt('b'),txt('  ')]),'T');
  assert.deepEqual(postGroups({text:'a\nb',blocks:[txt('a'),txt('b')]}),[{type:'text',text:'a\nb'}]);
});
test('posts without stored blocks are text then media, and block summaries stay in sync',()=>{
  const attachments=[{id:'1',name:'1',kind:'image' as const},{id:'2',name:'2',kind:'video' as const}];
  assert.deepEqual(postGroups({text:'Hello',attachments}),[{type:'text',text:'Hello'},{type:'media',attachments}]);
  assert.deepEqual(postGroups({text:'',attachments}),[{type:'media',attachments}]);
  const blocks=[{type:'text' as const,text:' one '},{type:'media' as const,attachment:attachments[0]},{type:'text' as const,text:'two'}];
  assert.deepEqual(blocksSummary(blocks),{text:'one\ntwo',attachments:[attachments[0]]});
});

test('composer blocks stay tidy: merged text, no stray empty boxes, always a place to type last',()=>{
  const text=(id:string,value:string,keep?:boolean)=>({id,type:'text' as const,text:value,keep});
  const media=(id:string)=>({id,type:'media' as const,file:new File(['x'],id+'.png',{type:'image/png'})});
  const shape=(blocks:any[])=>normalizeDraft(blocks).map(b=>b.type==='text'?(b.text?'T:'+b.text:'T'):'M').join(',');
  assert.equal(shape([]),'T');
  assert.equal(shape([text('a','')]),'T');
  assert.equal(shape([media('1')]),'M,T');
  // splitting a text box around the caret leaves text, media, text
  assert.equal(shape([text('a','he'),media('1'),text('b','llo')]),'T:he,M,T:llo');
  // an empty box above the media is dropped, an empty box below stays as the place to type
  assert.equal(shape([text('a',''),media('1'),text('b','')]),'M,T');
  // removing the media between two text boxes merges them
  assert.equal(shape([text('a','one'),text('b','two')]),'T:one\ntwo');
  // moving media past the trailing empty box keeps a trailing box
  assert.equal(shape([text('a','hi'),text('b',''),media('1')]),'T:hi,M,T');
  // an explicitly added text box between two images stays even when empty
  assert.equal(shape([media('1'),text('k','',true),media('2')]),'M,T,M,T');
  // consecutive media stay as separate rows (they render as one group later)
  assert.equal(shape([media('1'),media('2'),text('a','x')]),'M,M,T:x');
});
