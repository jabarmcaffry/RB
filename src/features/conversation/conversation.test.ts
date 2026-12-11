import assert from 'node:assert/strict';
import test from 'node:test';
import {emptyData,type Reply} from '../../domain/model';
import {conversationAncestors,conversationReplyTarget,replyFeedback,savedContributions,previousReplyView,type ReplyConversationHistory} from './conversation';
import {readRoute,routeHref} from '../../shared/routing/navigation';

const reply=(id:string,parent?:string,post='post'):Reply=>({id,parent,post,author:'author',text:id,created:1});

test('Back from a reply preview returns to its opener without visiting the unseen post root',()=>{
  const history:ReplyConversationHistory[]=[{postId:'repost',nav:{stack:['earlier'],depth:1},targetPostId:'original',entryDepth:1}];
  const previous=previousReplyView('original',{stack:['selected'],depth:1},history);
  assert.deepEqual(previous,{postId:'repost',nav:{stack:['earlier'],depth:1},history:[]});
  assert.equal(history.length,1);
});

test('Back through opened nested replies reaches the preview before returning to its opener',()=>{
  const history:ReplyConversationHistory[]=[{postId:'repost',nav:{stack:[],depth:0},targetPostId:'original',entryDepth:1}];
  const nested=previousReplyView('original',{stack:['selected','child'],depth:2},history)!;
  assert.deepEqual(nested,{postId:'original',nav:{stack:['selected'],depth:1},history});
  assert.equal(previousReplyView(nested.postId,nested.nav,nested.history)?.postId,'repost');
});

test('Back keeps actual root-list navigation and same-post preview return points',()=>{
  assert.deepEqual(previousReplyView('original',{stack:['selected'],depth:1},[]),{postId:'original',nav:{stack:[],depth:0},history:[]});
  const history:ReplyConversationHistory[]=[{postId:'same',nav:{stack:['opener','nested'],depth:2},targetPostId:'same',entryDepth:1}];
  assert.deepEqual(previousReplyView('same',{stack:['preview'],depth:1},history)?.nav,{stack:['opener','nested'],depth:2});
  assert.equal(previousReplyView('original',{stack:[],depth:0},[]),null);
});

test('conversation context follows the selected reply to the root in order',()=>{
  const replies=[reply('root'),reply('child','root'),reply('selected','child'),reply('unrelated')];
  assert.deepEqual(conversationAncestors(replies,'selected').map(item=>item.id),['root','child']);
  assert.deepEqual(conversationAncestors(replies,'root'),[]);
  assert.deepEqual(conversationAncestors(replies,'missing'),[]);
});

test('conversation context stops at missing, cross-post, and circular parents',()=>{
  assert.deepEqual(conversationAncestors([reply('selected','missing')],'selected'),[]);
  assert.deepEqual(conversationAncestors([reply('selected','other'),reply('other',undefined,'another-post')],'selected'),[]);
  assert.deepEqual(conversationAncestors([reply('a','b'),reply('b','a')],'a').map(item=>item.id),['b']);
});

test('the composer targets an explicit reply or the selected comment, otherwise the post',()=>{
  const replies=[reply('selected'),reply('explicit'),reply('other',undefined,'another-post')];
  assert.equal(conversationReplyTarget(replies,'post','selected')?.id,'selected');
  assert.equal(conversationReplyTarget(replies,'post','selected','explicit')?.id,'explicit');
  assert.equal(conversationReplyTarget(replies,'post','selected','other')?.id,'selected');
  assert.equal(conversationReplyTarget(replies,'post','selected',null),undefined);
  assert.equal(conversationReplyTarget(replies,'post','missing'),undefined);
  assert.equal(conversationReplyTarget(replies,'post'),undefined);
});

test('reply feedback switches between like and private dislike and can be undone',()=>{
  const data=emptyData();data.replies=[reply('comment')];data.people=[{id:'viewer',name:'Viewer',username:'viewer',bio:'',color:'sage'}];
  const liked=replyFeedback(data,'comment','viewer','like');
  assert.deepEqual(liked.likes.comment,['viewer']);
  const disliked=replyFeedback(liked,'comment','viewer','dislike');
  assert.deepEqual(disliked.likes.comment,[]);assert.deepEqual(disliked.dislikes?.comment,['viewer']);
  const undone=replyFeedback(disliked,'comment','viewer','dislike');assert.deepEqual(undone.dislikes?.comment,[]);
  const reliked=replyFeedback(disliked,'comment','viewer','like');assert.deepEqual(reliked.dislikes?.comment,[]);
  assert.equal(replyFeedback(data,'missing','viewer','dislike'),data);
});

test('saved comments remain independent items and unavailable or blocked content is omitted',()=>{
  const data=emptyData();data.posts=[{id:'post',author:'author',text:'Post',created:1,topic:''}];
  data.replies=[reply('root'),reply('nested','root'),reply('blocked'),reply('orphan',undefined,'missing')];data.replies[2].author='blocked-author';
  data.blocks.viewer=['blocked-author'];data.saves.viewer=['post','nested','missing','blocked','orphan'];
  const saved=savedContributions(data,'viewer');
  assert.deepEqual(saved.map(item=>item.kind),['reply','post']);
  assert.equal(saved[0].kind==='reply'&&saved[0].reply.id,'nested');
  assert.deepEqual(data.saves.viewer,['post','nested','missing','blocked','orphan']);
});

test('shared comment URLs keep their selected reply through parsing and canonicalization',()=>{
  const data=emptyData(),postId='11111111-1111-4111-8111-111111111111',postShortId='pA12bc34De',replyId='22222222-2222-4222-8222-222222222222',replyShortId='rA12bc34De';
  data.people=[{id:'author',name:'Author',username:'author',bio:'',color:'sage'}];data.posts=[{id:postId,shortId:postShortId,author:'author',text:'Post',created:1,topic:''}];
  data.replies=[{id:replyId,shortId:replyShortId,post:postId,author:'author',text:'Reply',created:2}];
  for(const base of ['', '/local']){
    const href=routeHref(data,{page:'post',value:postId,replyId},base),url=new URL(href,'https://rebur.test');
    const parsed=readRoute(data,{pathname:url.pathname,search:url.search,hash:''});
    assert.equal(parsed.replyId,replyShortId);assert.equal(parsed.value,postShortId);
    assert.equal(routeHref(data,parsed,base),href);
  }
});
