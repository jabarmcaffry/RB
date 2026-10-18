import assert from 'node:assert/strict';
import test from 'node:test';
import { rateLimitScope } from './public-auth.mjs';

test('rate limits are scoped to normalized API routes and methods',()=>{
  const first='https://www.rebur.co/api/posts/11111111-1111-4111-8111-111111111111';
  const second='https://www.rebur.co/api/posts/22222222-2222-4222-8222-222222222222';
  assert.equal(rateLimitScope(new Request(first,{method:'DELETE'})),'DELETE:/api/posts/:id');
  assert.equal(rateLimitScope(new Request(second,{method:'DELETE'})),'DELETE:/api/posts/:id');
  assert.notEqual(rateLimitScope(new Request(first,{method:'DELETE'})),rateLimitScope(new Request('https://www.rebur.co/api/posts',{method:'POST'})));
  assert.notEqual(rateLimitScope(new Request(first,{method:'DELETE'})),rateLimitScope(new Request(first,{method:'PATCH'})));
});
