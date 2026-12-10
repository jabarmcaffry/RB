import test from 'node:test';
import assert from 'node:assert/strict';
import {buildConversationIndex,matchingReply,searchConversations} from './search';
import {emptyData,type Data,type Post} from '../../domain/model';
import {filterMutedContent} from '../../domain/settings';
import {postCharacterLimit} from '../../shared/runtime/app-mode';

function conversations():Data {
  const data=emptyData();data.current='reader';
  data.posts=[{id:'post',author:'author',text:'How do you keep plants alive?',topic:'',created:1},{id:'other',author:'author',text:'A quiet weekend',topic:'',created:2}];
  data.replies=[{id:'reply',post:'post',author:'helper',text:'Orchid roots need drainage and indirect light.',created:3}];
  return data;
}

test('search finds a reply-only match and returns the unchanged parent with a matching reply',()=>{
  const data=conversations(),before=structuredClone(data),index=buildConversationIndex(data);
  const results=searchConversations(data,'orchid drainage',index);
  assert.deepEqual(results,[data.posts[0]]);
  assert.equal(results[0],data.posts[0]);
  assert.equal(matchingReply(data,results[0],'orchid drainage',index)?.id,'reply');
  assert.equal(matchingReply(data,results[0],'plants',index),undefined);
  assert.deepEqual(data,before);
});

test('blocked and muted replies and inaccessible parent conversations are not searchable',()=>{
  const data=conversations();data.blocks.reader=['helper'];
  assert.deepEqual(searchConversations(data,'orchid'),[]);
  data.blocks={};
  assert.deepEqual(searchConversations(filterMutedContent(data,'orchid'),'orchid'),[]);
  data.posts[0].audience='followers';
  assert.deepEqual(searchConversations(filterMutedContent(data,''),'orchid'),[]);
});

test('multiple matching replies produce one conversation and prefer the most complete reply',()=>{
  const data=conversations();
  data.replies.unshift({id:'partial',post:'post',author:'helper',text:'I grow orchids. Drainage matters.',created:1});
  data.replies.push({id:'full',post:'post',author:'helper',text:'Orchid drainage light',created:4});
  assert.equal(searchConversations(data,'orchid drainage light').length,1);
  assert.equal(matchingReply(data,data.posts[0],'orchid drainage light')?.id,'reply');
});

test('nested replies cannot match or replace the preview for their post',()=>{
  const data=conversations();
  data.replies.push({id:'nested',post:'post',parent:'reply',author:'reader',text:'Orchid drainage light aeration',created:4});
  const index=buildConversationIndex(data);
  assert.deepEqual(searchConversations(data,'aeration',index),[]);
  assert.equal(matchingReply(data,data.posts[0],'orchid aeration',index)?.id,'reply');
});

test('regular posts and local testing allow 2,048 characters',()=>{
  assert.equal(postCharacterLimit(false),2048);
  assert.equal(postCharacterLimit(true),2048);
});
