import test from 'node:test';
import assert from 'node:assert/strict';
import {freshLocalData} from '../local-testing/local-data';
import {toggleReplyRepost,removePost,feedEntries} from '../../domain/model';
import {filterMutedContent} from '../../domain/settings';
import {searchConversations} from '../discovery/search';
import {mergePublicContent} from '../feed/merge-public-content';

test('local reply reposts keep independent engagement, source context, search, and undo',()=>{
  const data=freshLocalData(),reply=data.replies[0];
  const next=toggleReplyRepost(data,reply.id,100,'A helpful answer','repost');
  assert.equal(next.posts.length,data.posts.length+1);
  assert.deepEqual(next.replies,data.replies);
  assert.deepEqual(next.likes,data.likes);
  assert.equal(next.posts[0].quotedReply,reply.id);
  assert.equal(next.posts[0].author,data.current);
  assert.equal(next.posts[0].text,'A helpful answer');
  assert.ok(feedEntries(next).some(entry=>entry.post.id==='repost'));
  assert.ok(searchConversations(next,reply.text).some(post=>post.id==='repost'));
  const undone=toggleReplyRepost(next,reply.id);
  assert.ok(!undone.posts.some(post=>post.id==='repost'));
  assert.deepEqual(undone.replies,data.replies);
  const removed=removePost(next,reply.post);
  assert.ok(!filterMutedContent(removed,'').posts.some(post=>post.id==='repost'));
});

test('local reposts cannot amplify private, blocked, deleted, or muted reply sources',()=>{
  const data=freshLocalData(),reply=data.replies[0],parent=data.posts.find(post=>post.id===reply.post)!;
  const quoted=toggleReplyRepost(data,reply.id,100,'','repost');
  for(const author of new Set([parent.author,reply.author])){
    const restricted={...data,settings:{...data.settings,[author]:{privateAccount:true}}};
    assert.equal(toggleReplyRepost(restricted,reply.id),restricted);
    assert.ok(!filterMutedContent({...quoted,settings:restricted.settings},'').posts.some(post=>post.id==='repost'));
    const blocked={...data,blocks:{...data.blocks,[author]:[data.current!]}};
    assert.equal(toggleReplyRepost(blocked,reply.id),blocked);
    assert.ok(!filterMutedContent({...quoted,blocks:blocked.blocks},'').posts.some(post=>post.id==='repost'));
  }
  assert.ok(!filterMutedContent(quoted,reply.text).posts.some(post=>post.id==='repost'));
  assert.ok(!filterMutedContent({...quoted,replies:[]},'').posts.some(post=>post.id==='repost'));
  assert.equal(toggleReplyRepost({...data,current:null},reply.id).posts.length,data.posts.length);
});

test('public reply reposts preserve author details and thread links without inventing a source post',()=>{
  const data=mergePublicContent(freshLocalData(),{posts:[{id:'repost',author:'sharer',name:'Sharer',username:'sharer',text:'',created_at:'2026-01-01',quoted_reply:'answer',quoted_reply_data:{id:'answer',post:'thread',author:'helper',name:'Helpful Person',username:'helper',text:'Orchid drainage advice',created:'2026-01-01'},replies:[{id:'new-reply',post:'repost',author:'helper',name:'Helpful Person',username:'helper',text:'Thanks',created:'2026-01-01',repostCount:3,viewerRepostId:'mine'}]}]});
  const repost=data.posts.find(post=>post.id==='repost')!;
  assert.equal(repost.quotedReplyData?.post,'thread');
  assert.equal(data.people.find(person=>person.id==='helper')?.name,'Helpful Person');
  assert.ok(!data.posts.some(post=>post.id==='thread'));
  assert.ok(searchConversations(data,'orchid drainage').some(post=>post.id==='repost'));
  assert.equal(data.replies.find(reply=>reply.id==='new-reply')?.serverRepostCount,3);
  assert.equal(data.replies.find(reply=>reply.id==='new-reply')?.serverRepostId,'mine');
});
