import assert from 'node:assert/strict';
import test from 'node:test';
import {MAX_POST_MEDIA,MAX_POST_VIDEOS,postMediaLimitError} from './post-media-limits.mjs';

test('post media permits up to five images or four images and one video',()=>{
  assert.equal(MAX_POST_MEDIA,5);
  assert.equal(MAX_POST_VIDEOS,1);
  assert.equal(postMediaLimitError(Array(5).fill({kind:'image'})),null);
  assert.equal(postMediaLimitError([{kind:'video'},...Array(4).fill({kind:'image'})]),null);
  assert.equal(postMediaLimitError([{kind:'image'},{kind:'video'},{kind:'image'},{kind:'image'},{kind:'image'}]),null);
});

test('post media rejects more than five items and more than one video',()=>{
  assert.match(postMediaLimitError(Array(6).fill({kind:'image'})),/up to 5 media items/);
  assert.match(postMediaLimitError([{kind:'video'},{kind:'video'},...Array(3).fill({kind:'image'})]),/one video/);
});
