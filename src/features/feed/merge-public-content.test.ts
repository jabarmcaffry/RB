import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyData} from '../../domain/model';
import {mergePublicContent} from './merge-public-content';

test('a reposted original keeps its media when only the repost is loaded',()=>{
  const attachment={id:'m1',name:'a.png',kind:'image',position:0,state:'published'};
  const data=mergePublicContent(emptyData(),{posts:[{id:'repost',author:'a',username:'a',text:'',created_at:'2026-12-01',quoted_post:'original',
    quoted_post_data:{id:'original',author:'b',username:'b',text:'Look',created:'2026-11-30',attachments:[attachment],content_blocks:[{type:'text',text:'Look'},{type:'media',position:0}]}}]});
  const original=data.posts.find(post=>post.id==='original')!;
  assert.equal(original.attachments?.length,1);
  assert.equal(original.blocks?.length,2);
});

test('a repost does not reset what is already known about the original',()=>{
  const known={...emptyData(),posts:[{id:'original',author:'b',text:'Look',topic:'',created:1,serverLikeCount:7,serverLiked:true}]};
  const data=mergePublicContent(known,{posts:[{id:'repost',author:'a',username:'a',text:'',created_at:'2026-12-01',quoted_post:'original',
    quoted_post_data:{id:'original',author:'b',username:'b',text:'Look',created:'2026-11-30'}}]});
  const original=data.posts.find(post=>post.id==='original')!;
  assert.equal(original.serverLikeCount,7);
  assert.equal(original.serverLiked,true);
});
