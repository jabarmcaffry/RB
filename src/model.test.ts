import test from 'node:test';
import { buildSearchIndex, surpriseCandidates } from './search';
import { routeHref, readRoute } from './navigation';
import assert from 'node:assert/strict';
import { attachmentsOf, migrateReposts, feedEntries, replyPairConversation, sideRepliesView, replyThreadRoot, toggleRepost, loadData, removePost, recordPostView, searchPosts, seed, STORAGE_KEY, toggle } from './model';

test('search finds words anywhere in conversation bodies',()=>{
  assert.ok(searchPosts(seed,'Is university worth the money?').some(p=>p.author==='alex'));
  assert.equal(searchPosts(seed,'pottery')[0]?.topic,'Creativity');
  assert.equal(searchPosts(seed,'quantum zebras').length,0);
  assert.equal(searchPosts(seed,'   ').length,0);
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
test('reply-pair focus finds exchanges at any reply depth without crossing top-level threads',()=>{
  const replies=[
    {id:'root',post:'post',author:'alex',text:'Root',created:1},
    {id:'first',post:'post',author:'jordan',text:'First',created:2,parent:'root'},
    {id:'other-first',post:'post',author:'sam',text:'Other reply',created:3,parent:'root'},
    {id:'second',post:'post',author:'alex',text:'Second',created:4,parent:'first'},
    {id:'third',post:'post',author:'jordan',text:'Third',created:5,parent:'second'},
    {id:'fourth',post:'post',author:'sam',text:'Aside',created:6,parent:'third'},
    {id:'fifth',post:'post',author:'alex',text:'Back again',created:7,parent:'fourth'},
    {id:'sixth',post:'post',author:'maya',text:'Another aside',created:8,parent:'fifth'},
    {id:'seventh',post:'post',author:'jordan',text:'Another reply',created:9,parent:'sixth'},
    {id:'outsider-branch',post:'post',author:'sam',text:'Interruption',created:10,parent:'root'},
    {id:'return-to-pair',post:'post',author:'alex',text:'Return to pair',created:11,parent:'outsider-branch'},
    {id:'other-root',post:'post',author:'alex',text:'Separate comment',created:7},
    {id:'other-child',post:'post',author:'jordan',text:'Separate reply',created:8,parent:'other-root'}
  ];
  assert.deepEqual(replyPairConversation(replies,'root','root',['alex','jordan'],'first').map(reply=>reply.id),['first','second']);
  assert.deepEqual(replyPairConversation(replies,'root','first',['alex','jordan'],'second').map(reply=>reply.id),['first','second','third']);
  assert.deepEqual(replyPairConversation(replies,'root','fourth',['alex','sam'],'fifth').map(reply=>reply.id),['first','second','third','fourth','fifth','sixth']);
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
  const legacy={...d};delete legacy.preferences;
  stored=JSON.stringify(legacy);assert.deepEqual(loadData().data.preferences,{});
  const oldData=structuredClone(seed);const friendPost=oldData.posts.find(p=>p.author==='eli')!;const friendPostId=friendPost.id;friendPost.id='friends';
  oldData.replies.filter(reply=>reply.post===friendPostId).forEach(reply=>reply.post='friends');oldData.likes={friends:['local']};oldData.saves={local:['friends']};
  oldData.notices=[{id:'n',user:'local',actor:'eli',post:'friends',text:'Reply',read:false,created:1}];oldData.reports=[{id:'report',user:'local',target:'friends',reason:'Spam',created:1}];
  stored=JSON.stringify(oldData);const migrated=loadData().data;
  assert.ok(migrated.posts.some(post=>post.id===friendPostId));assert.ok(migrated.replies.some(reply=>reply.post===friendPostId));
  assert.deepEqual(migrated.likes[friendPostId],['local']);assert.deepEqual(migrated.saves.local,[friendPostId]);
  assert.equal(migrated.notices[0].post,friendPostId);assert.equal(migrated.reports[0].target,friendPostId);
  stored=JSON.stringify({...d,preferences:{local:'unknown'}});assert.ok(loadData().warning);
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

test('surprise searches body words, includes new content and excludes blocked content and the current query',()=>{
  const d=structuredClone(seed);d.current='local';d.blocks.local=['alex'];
  d.posts=[{id:'new',author:'sam',text:'Orbital gardening',topic:'Old category',created:2},{id:'blocked',author:'alex',text:'Volcano',topic:'Education',created:1}];
  assert.deepEqual(surpriseCandidates(d),['orbital','gardening']);
  assert.deepEqual(surpriseCandidates(d,'ORBITAL'),['gardening']);
  for(const query of surpriseCandidates(d))assert.ok(searchPosts(d,query).length>0);
  d.posts=[];assert.deepEqual(surpriseCandidates(d),[]);
});

test('new post URLs use the known author before the post state commits',()=>{
  const d=structuredClone(seed);
  assert.equal(routeHref(d,{page:'post',value:'new-id',username:'new_author'}),'/@new_author/p/new-id');
  assert.equal(routeHref(d,{page:'post',value:'missing'}),'/p/missing');
  const post=d.posts[0];
  assert.equal(routeHref(d,{page:'post',value:post.id,username:'unknown'}),'/@maya/p/'+post.id);
  assert.equal(routeHref(d,{page:'post',value:'slower'}),'/@maya/p/'+post.id);
});


test('every default tab uses root while explicit tab URLs remain available',()=>{
  const d=structuredClone(seed);
  const at=(pathname:string,search='')=>readRoute(d,{pathname,search,hash:''});
  assert.equal(routeHref(d,{page:'home',value:''}),'/');
  assert.equal(at('/').page,'home');
  d.current='local';
  const paths={home:'/search','for-you':'/for-you'};
  for(const selected of ['home','for-you'] as const){
    d.preferences={local:selected};
    assert.equal(at('/').page,selected);
    for(const tab of ['home','for-you'] as const){
      assert.equal(routeHref(d,{page:tab,value:''}),tab===selected?'/':paths[tab]);
      assert.equal(at(paths[tab]).page,tab);
    }
    assert.equal(at('/following').page,'for-you');
    assert.equal(routeHref(d,{page:'following',value:''}),routeHref(d,{page:'for-you',value:''}));
    assert.deepEqual(at('/search','?q=orbital%20gardening'),{page:'search',value:'orbital gardening'});
  }
});


test('reposts are independent posts with their own URLs and engagement',()=>{
  const d=structuredClone(seed);d.current='sam';const original=d.posts[0];
  const added=toggleRepost(d,original.id,123,'  My take  ','repost-id');
  const repost=added.posts.find(p=>p.id==='repost-id')!;
  assert.equal(repost.author,'sam');assert.equal(repost.text,'My take');assert.equal(repost.quotedPost,original.id);
  assert.equal(routeHref(added,{page:'post',value:repost.id}),'/@sam/p/repost-id');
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

test('legacy reposts migrate once without moving original replies or likes',()=>{
  const d=structuredClone(seed);d.current='sam';const id=d.posts[0].id;
  d.reposts=[{user:'sam',post:id,created:123,comment:'My take'}];
  const migrated=migrateReposts(d);const repost=migrated.posts.find(p=>p.quotedPost===id)!;
  assert.equal(repost.author,'sam');assert.equal(repost.text,'My take');assert.equal(migrated.reposts?.[0].id,repost.id);
  assert.deepEqual(migrated.replies,d.replies);assert.deepEqual(migrated.likes,d.likes);
  assert.deepEqual(migrateReposts(migrated),migrated);
  let stored=JSON.stringify(migrated);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});
  assert.deepEqual(loadData().data.posts,migrated.posts);
  stored=JSON.stringify({...d,reposts:[{user:'sam',post:'slower',created:123}]});
  assert.equal(loadData().data.posts.find(p=>p.quotedPost)?.quotedPost,id);
  stored=JSON.stringify({...d,reposts:[{post:id}]});assert.ok(loadData().warning);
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

test('focused conversation excludes a matching author replying in an unrelated context',()=>{
  const replies=[
    {id:'jordan-root',post:'post',author:'jordan',text:'College experience',created:1},
    {id:'yooo',post:'post',author:'john',text:'Yooo',parent:'jordan-root',created:2},
    {id:'how-are-you',post:'post',author:'jabar',text:'How are you?',parent:'yooo',created:3},
    {id:'im-alr',post:'post',author:'john',text:'I’m alr, thanks for asking.',parent:'how-are-you',created:4},
    {id:'aint-gonna-lie',post:'post',author:'john',text:'Ain’t gonna lie…',parent:'jordan-root',created:5},
    {id:'jordan-response',post:'post',author:'jordan',text:'Agreed',parent:'aint-gonna-lie',created:6},
    {id:'other-post',post:'elsewhere',author:'john',text:'Elsewhere',parent:'jordan-root',created:7}
  ];
  assert.deepEqual(replyPairConversation(replies,'jordan-root','jordan-root',['john','jordan'],'yooo').map(r=>r.id),['yooo','how-are-you']);
  assert.deepEqual(replyPairConversation(replies,'jordan-root','yooo',['jabar','john'],'how-are-you').map(r=>r.id),['yooo','how-are-you','im-alr']);
  assert.deepEqual(replyPairConversation(replies,'jordan-root','how-are-you',['john','jabar'],'im-alr').map(r=>r.id),['yooo','how-are-you','im-alr']);
  assert.deepEqual(replyPairConversation(replies,'jordan-root','missing',['john','jordan'],'missing'),[]);
});

test('a reply opens all its direct children one level while a leaf only shows matching direct siblings',()=>{
  const replies=[
    {id:'root',post:'post',author:'maya',text:'First job?',created:1},
    {id:'cafe',post:'post',author:'sam',text:'Café',parent:'root',created:2},
    {id:'enjoy',post:'post',author:'maya',text:'Enjoy it?',parent:'cafe',created:3},
    {id:'team',post:'post',author:'sam',text:'Great team',parent:'enjoy',created:4},
    {id:'papers',post:'post',author:'sam',text:'Newspapers',parent:'root',created:5},
    {id:'aside',post:'post',author:'john',text:'How are you?',parent:'cafe',created:6},
    {id:'aside-answer',post:'post',author:'sam',text:'Fine',parent:'aside',created:7}
  ];
  const focus=(parent:string,selected:string)=>replyPairConversation(replies,'root',parent,['maya','sam'],selected).map(r=>r.id);
  assert.deepEqual(focus('root','cafe'),['cafe','enjoy','aside']);
  assert.deepEqual(focus('root','papers'),['cafe','papers']);
  assert.deepEqual(focus('cafe','enjoy'),['cafe','enjoy','team']);
  assert.deepEqual(focus('enjoy','team'),['cafe','enjoy','team']);
  assert.deepEqual(replyPairConversation(replies.filter(r=>!['enjoy','team'].includes(r.id)),'root','root',['maya','sam'],'cafe').map(r=>r.id),['cafe','aside']);
  assert.deepEqual(replyPairConversation(replies,'root','root',['maya','sam'],'team'),[]);
});


test('gallery attachments persist while legacy single attachments remain available',()=>{
  const legacy={id:'legacy',name:'legacy.jpg',kind:'image' as const};
  assert.deepEqual(attachmentsOf({attachment:legacy}),[legacy]);
  const d=structuredClone(seed);const gallery=[legacy,{id:'clip',name:'walk.mp4',kind:'video' as const}];
  d.posts[0]={...d.posts[0],attachments:gallery};
  let stored=JSON.stringify(d);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});
  const restored=loadData().data.posts[0];
  assert.deepEqual(attachmentsOf(restored),gallery);
  stored=JSON.stringify({...d,posts:[{...d.posts[0],attachments:[]}]});
  assert.ok(loadData().warning);
  stored=JSON.stringify({...d,posts:[{...d.posts[0],attachments:[{id:'bad',name:'bad.bin',kind:'file'}]}]});
  assert.ok(loadData().warning);
});

test('a reply with children opens its children; a leaf shows its siblings',()=>{
  const replies=[
    {id:'root',post:'post',author:'jordan',text:'Worth it?',created:1},
    {id:'yooo',post:'post',author:'john',text:'Yooo',parent:'root',created:2},
    {id:'wsp',post:'post',author:'jabar',text:'Wsp gang',parent:'yooo',created:3},
    {id:'cool',post:'post',author:'jabar',text:'Lowkey that’s cool',parent:'root',created:4},
    {id:'alr',post:'post',author:'john',text:'I’m alr',parent:'wsp',created:5},
    {id:'agl',post:'post',author:'john',text:'Ain’t gonna lie',parent:'root',created:6}
  ];
  const focus=(rs:typeof replies,parent:string,selected:string,authors:[string,string])=>replyPairConversation(rs,'root',parent,authors,selected).map(r=>r.id);
  assert.deepEqual(focus(replies,'root','yooo',['john','jordan']),['yooo','wsp']);
  assert.deepEqual(focus(replies,'root','agl',['john','jordan']),['yooo','agl']);
  assert.deepEqual(focus(replies,'root','cool',['jabar','jordan']),['cool']);
  assert.deepEqual(focus(replies,'yooo','wsp',['jabar','john']),['yooo','wsp','alr']);
  // When yooo loses its children it becomes a leaf and shows its sibling instead.
  assert.deepEqual(focus(replies.filter(r=>!['wsp','alr'].includes(r.id)),'root','yooo',['john','jordan']),['yooo','agl']);
});

test('focus shows every direct child of a reply, and each child opens its own children',()=>{
  const replies=[
    {id:'root',post:'post',author:'jordan',text:'Worth it?',created:1},
    {id:'yooo',post:'post',author:'john',text:'Yooo',parent:'root',created:2},
    {id:'wsp',post:'post',author:'jabar',text:'Wsp',parent:'yooo',created:3},
    {id:'hey',post:'post',author:'kim',text:'Hey',parent:'yooo',created:4},
    {id:'alr',post:'post',author:'john',text:'Alr',parent:'wsp',created:5},
    {id:'lol',post:'post',author:'jordan',text:'Lol',parent:'hey',created:6},
    {id:'ok',post:'post',author:'kim',text:'Ok',parent:'hey',created:7}
  ];
  assert.deepEqual(replyPairConversation(replies,'root','root',['john','jordan'],'yooo').map(r=>r.id),['yooo','wsp','hey']);
  assert.deepEqual(replyPairConversation(replies,'root','yooo',['kim','john'],'hey').map(r=>r.id),['yooo','hey','lol','ok']);
  assert.deepEqual(replyPairConversation(replies,'root','yooo',['jabar','john'],'wsp').map(r=>r.id),['yooo','wsp','alr']);
});

test('side replies keep everything above the reply and swap in its children below',()=>{
  const replies=[
    {id:'root',post:'post',author:'jordan',text:'Worth it?',created:1},
    {id:'yooo',post:'post',author:'john',text:'Yooo',parent:'root',created:2},
    {id:'wsp',post:'post',author:'jabar',text:'Wsp',parent:'yooo',created:3},
    {id:'hey',post:'post',author:'kim',text:'Hey',parent:'yooo',created:4},
    {id:'alr',post:'post',author:'john',text:'Alr',parent:'wsp',created:5},
    {id:'lol',post:'post',author:'jordan',text:'Lol',parent:'hey',created:6},
    {id:'ok',post:'post',author:'kim',text:'Ok',parent:'hey',created:7}
  ];
  const shown=['yooo','wsp','hey'];
  // Wsp gang is above Hey!, so it stays
  assert.deepEqual(sideRepliesView(shown,'hey',replies),{ids:['yooo','wsp','hey','lol','ok'],count:2});
  // Hey! is below Wsp gang, so it goes
  assert.deepEqual(sideRepliesView(shown,'wsp',replies),{ids:['yooo','wsp','alr'],count:1});
  // Repeating from inside a side view keeps the same rule
  assert.deepEqual(sideRepliesView(['yooo','wsp','hey','lol','ok'],'lol',replies),null);
  assert.equal(sideRepliesView(shown,'yooo',replies)?.count,2);
  assert.equal(sideRepliesView(shown,'missing',replies),null);
});
