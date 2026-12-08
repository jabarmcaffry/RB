import assert from 'node:assert/strict';
import test from 'node:test';
import {MAX_POST_MEDIA,MAX_POST_VIDEOS,postMediaLimitError} from './post-media-limits.mjs';

test('post media permits six images or five images and one video',()=>{
  assert.equal(MAX_POST_MEDIA,6);
  assert.equal(MAX_POST_VIDEOS,1);
  assert.equal(postMediaLimitError(Array(6).fill({kind:'image'})),null);
  assert.equal(postMediaLimitError([{kind:'video'},...Array(5).fill({kind:'image'})]),null);
});

test('post media rejects more than six items and more than one video',()=>{
  assert.match(postMediaLimitError(Array(7).fill({kind:'image'})),/six media items/);
  assert.match(postMediaLimitError([{kind:'video'},{kind:'video'}]),/one video/);
});
