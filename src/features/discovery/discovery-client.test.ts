import test from 'node:test';
import assert from 'node:assert/strict';
import {mergePublicContent} from '../feed/merge-public-content';
import {emptyData} from '../../domain/model';
import {matchingReply,searchConversations} from './search';
import {filterMutedContent} from '../../domain/settings';

const post=(id:string,text:string,replies:unknown[]=[])=>({id,text,author:'author',username:'author',name:'Author',created_at:'2026-01-01T00:00:00Z',audience:'everyone',private_account:false,replies});
const reply=(id:string,post:string,text:string)=>({id,post,text,author:'helper',username:'helper',name:'Helper',created:'2026-01-01T00:00:00Z'});

test('loading another page preserves earlier matching posts and their replies',()=>{
  let data=mergePublicContent(emptyData(),{posts:[post('one','A question',[reply('answer','one','Orchid drainage advice')])]});
  data=mergePublicContent(data,{posts:[post('two','Orchid drainage experience')]});
  assert.equal(searchConversations(data,'orchid drainage').length,2);
  assert.equal(matchingReply(data,data.posts.find(post=>post.id==='one')!,'orchid drainage')?.id,'answer');
  data=mergePublicContent(data,{posts:[post('two','A revised account')]});
  assert.equal(searchConversations(data,'orchid drainage').length,1);
  assert.ok(data.replies.some(reply=>reply.id==='answer'));
});

test('refresh removes withdrawn replies on that post and carries private-account visibility',()=>{
  let data=mergePublicContent(emptyData(),{posts:[post('one','Question',[reply('answer','one','Orchid advice')])]});
  data=mergePublicContent(data,{posts:[{...post('one','Question'),private_account:true}]});
  assert.equal(data.replies.length,0);
  assert.equal(data.settings?.author?.privateAccount,true);
  assert.equal(filterMutedContent(data,'').posts.length,0);
});
