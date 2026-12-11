import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyData} from '../../domain/model';
import {readRoute} from './navigation';

test('short-ID canonical post paths parse slugs and reply deep links',()=>{
  assert.deepEqual(readRoute(emptyData(),{
    pathname:'/\u0040current_user/p/aB39xY8kLm/a-descriptive-slug',
    search:'?r=qR28mN4zTa',
    hash:'',
  }),{page:'post',value:'aB39xY8kLm',username:'current_user',replyId:'qR28mN4zTa'});
});

test('old UUID post paths and the former reply query are not public routes',()=>{
  assert.equal(readRoute(emptyData(),{
    pathname:'/\u0040old_name/p/12345678-1234-4234-8234-123456789abc',
    search:'?reply=legacy-reply-id',
    hash:'',
  }).page,'not-found');
  assert.equal(readRoute(emptyData(),{
    pathname:'/\u0040current_user/p/aB39xY8kLm/post-slug',
    search:'?reply=ignored-reply-id',
    hash:'',
  }).replyId,undefined);
});
