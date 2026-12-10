import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyData,type Data,type Post,type Reply} from '../../domain/model';
import {feedback,following,blocking,repostState,deleteReply} from './social-changes';
import {orderSubmissions} from '../../shared/storage/submission-storage';

test('feedback replays exact intent without double counting and leaves other people’s likes intact',()=>{
  const data={...emptyData(),current:'a',posts:[{id:'p',author:'b',text:'hello',topic:'',created:0,serverBacked:true,serverLiked:false,serverLikeCount:7}],likes:{p:['b']}};
  const liked=feedback(data,'post','p','a',true,false);
  assert.equal(liked.posts[0].serverLikeCount,8);
  assert.equal(feedback(liked,'post','p','a',true,false).posts[0].serverLikeCount,8);
  const disliked=feedback(liked,'post','p','a',false,true,7);
  assert.deepEqual(disliked.likes.p,['b']);assert.deepEqual(disliked.dislikes?.p,['a']);assert.equal(disliked.posts[0].serverLikeCount,7);
});
test('follow and block intents stay stable when replayed over changing relationships',()=>{
  let data:Data={...emptyData(),current:'a',people:[{id:'b',name:'B',username:'b',bio:'',color:'sage',followers:4}]};
  data=following(data,'a','b',true,false);data=following(data,'a','b',true,false);
  assert.equal(data.people[0].followers,5);
  data=following(data,'b','a',false,true);data=blocking(data,'a','b',true);
  assert.deepEqual(data.follows.a,[]);assert.deepEqual(data.followRequests,[]);assert.equal(data.people[0].followers,4);
  assert.deepEqual(blocking(data,'a','b',false).blocks.a,[]);
});
test('repost intent counts once; deleting a reply removes descendants and their reposts',()=>{
  const post:Post={id:'p',author:'a',text:'Post',topic:'',created:0,serverRepostCount:3};
  const replies:Reply[]=[{id:'r',post:'p',author:'b',text:'Reply',created:1},{id:'child',post:'p',parent:'r',author:'c',text:'Child',created:2}];
  let data={...emptyData(),posts:[post,{...post,id:'quote',quotedReply:'child'}],replies};
  data=repostState(repostState(data,'post','p',true,'q'),'post','p',true,'q');assert.equal(data.posts[0].serverRepostCount,4);
  const deleted=deleteReply(data,'r');assert.equal(deleted.replies.length,0);assert.deepEqual(deleted.posts.map(post=>post.id),['p']);
});
test('unfinished posts, replies, and reposts restore in dependency order even at the same timestamp',()=>{
  const post:Post={id:'post',author:'a',text:'P',topic:'',created:0};
  const reply:Reply={id:'reply',post:'post',author:'a',text:'R',created:0};
  const rows=orderSubmissions([{kind:'post',entry:{...post,id:'quote',quotedReply:'child'}},{kind:'reply',entry:{...reply,id:'child',parent:'reply'}},{kind:'reply',entry:reply},{kind:'post',entry:post}]);
  assert.deepEqual(rows.map(row=>row.entry.id),['post','reply','child','quote']);
});
