import test from 'node:test';
import { buildSearchIndex, surpriseCandidates } from './search';
import { routeHref, readRoute } from './navigation';
import assert from 'node:assert/strict';
import { feedEntries, replyPairConversation, replyThreadRoot, toggleRepost, loadData, removePost, searchPosts, seed, STORAGE_KEY, toggle } from './model';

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
test('search treats all body paragraphs equally rather than favoring a title line',()=>{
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
  assert.deepEqual(replyPairConversation(replies,'root','root',['alex','jordan']).map(reply=>reply.id),['first','second','third','fifth','seventh','return-to-pair']);
  assert.deepEqual(replyPairConversation(replies,'root','first',['alex','jordan']).map(reply=>reply.id),['first','second','third','fifth','seventh']);
  assert.deepEqual(replyPairConversation(replies,'root','fifth',['alex','jordan']).map(reply=>reply.id),['first','second','third','fourth','fifth','seventh']);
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
  stored=JSON.stringify(d);assert.equal(loadData().data.current,'local');assert.equal(loadData().data.preferences?.local,'following');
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
  assert.equal(routeHref(d,{page:'post',value:'new-id',username:'new_author'}),'/@new_author/post/new-id');
  assert.equal(routeHref(d,{page:'post',value:'missing'}),'/post/missing');
  const post=d.posts[0];
  assert.equal(routeHref(d,{page:'post',value:post.id,username:'unknown'}),'/@maya/post/'+post.id);
  assert.equal(routeHref(d,{page:'post',value:'slower'}),'/@maya/post/'+post.id);
});


test('every default tab uses root while explicit tab URLs remain available',()=>{
  const d=structuredClone(seed);
  const at=(pathname:string,search='')=>readRoute(d,{pathname,search,hash:''});
  assert.equal(routeHref(d,{page:'home',value:''}),'/');
  assert.equal(at('/').page,'home');
  d.current='local';
  const paths={home:'/search','for-you':'/for-you',following:'/following'};
  for(const selected of ['home','for-you','following'] as const){
    d.preferences={local:selected};
    assert.equal(at('/').page,selected);
    for(const tab of ['home','for-you','following'] as const){
      assert.equal(routeHref(d,{page:tab,value:''}),tab===selected?'/':paths[tab]);
      assert.equal(at(paths[tab]).page,tab);
    }
    assert.deepEqual(at('/search','?q=orbital%20gardening'),{page:'search',value:'orbital gardening'});
  }
});


test('reposts toggle once per profile, persist and are removed with the original',()=>{
  const d=structuredClone(seed);d.current='sam';const id=d.posts[0].id;
  const created=Date.now()+1000;
  const added=toggleRepost(d,id,created,'  My take  ');
  assert.deepEqual(added.reposts,[{user:'sam',post:id,created,comment:'My take'}]);
  assert.equal(feedEntries(added).find(entry=>entry.post.id===id)?.repostComment,'My take');
  assert.equal(d.reposts,undefined);
  assert.deepEqual(toggleRepost(added,id).reposts,[]);
  assert.deepEqual(removePost(added,id).reposts,[]);
  assert.equal(toggleRepost({...d,current:null},id).reposts,undefined);
  assert.equal(toggleRepost({...d,blocks:{sam:['maya']}},id).reposts,undefined);
  assert.equal(toggleRepost(d,'missing'),d);
  let stored=JSON.stringify(added);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});
  assert.deepEqual(loadData().data.reposts,added.reposts);
  stored=JSON.stringify({...d,reposts:[{user:'sam',post:'slower',created:123}]});
  assert.equal(loadData().data.reposts?.[0].post,id);
  stored=JSON.stringify({...d,reposts:[{post:id}]});assert.ok(loadData().warning);
});

test('following includes reposts from followed people and respects both author and reposter blocks',()=>{
  const d=structuredClone(seed);d.current='alex';d.follows.alex=['eli'];
  const post=d.posts.find(p=>p.author==='maya')!;
  d.reposts=[{user:'eli',post:post.id,created:Date.now()+1000}];
  const entries=feedEntries(d,true);
  assert.equal(entries[0].post.id,post.id);assert.equal(entries[0].repostedBy,'eli');
  d.follows.alex.push('maya');assert.equal(feedEntries(d,true).filter(e=>e.post.id===post.id).length,1);
  d.blocks.alex=['maya'];assert.ok(!feedEntries(d,true).some(e=>e.post.id===post.id));
  d.blocks.alex=['eli'];d.follows.alex=['eli'];assert.deepEqual(feedEntries(d,true),[]);
  assert.equal(feedEntries(d).find(e=>e.post.id===post.id)?.repostedBy,undefined);
});
