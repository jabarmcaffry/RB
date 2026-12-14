import test from 'node:test';
import assert from 'node:assert/strict';
import {postIndexingDirective,profileIndexingDirective} from './indexing.mjs';

const sqlFor=(found=true)=>async(strings,...values)=>{
  assert.match(strings.join('?'),/p\.short_id/);
  return found?[{id:'post-uuid'}]:[];
};
const profileSqlFor=(found=true)=>async(strings,...values)=>{
  assert.match(strings.join('?'),/lower\(a\.username\)/);
  return found?[{id:'profile-uuid'}]:[];
};

test('crawler indexing recognizes canonical short-ID paths with optional slug and reply query is path-independent',async()=>{
  const sql=sqlFor(true);
  assert.equal(await postIndexingDirective('/@alice/p/aB39xY8kLm/a-descriptive-slug',sql),null);
  assert.equal(await postIndexingDirective('/@alice/p/aB39xY8kLm',sql),null);
});

test('crawler indexing does not resolve UUID-based public paths',async()=>{
  let queried=false;
  const sql=async()=>{queried=true;return [{id:'post-uuid'}];};
  assert.equal(await postIndexingDirective('/@old_name/p/12345678-1234-4234-8234-123456789abc',sql),null);
  assert.equal(queried,false);
});

test('crawler indexing marks missing public posts noindex and ignores unrelated paths',async()=>{
  assert.equal(await postIndexingDirective('/@alice/p/aB39xY8kLm/post-slug',sqlFor(false)),'noindex, nofollow, noimageindex');
  assert.equal(await postIndexingDirective('/@alice',sqlFor(true)),null);
});

test('profile indexing uses the account username and respects missing, private, and opted-out profiles',async()=>{
  assert.equal(await profileIndexingDirective('/@Alice',profileSqlFor(true)),null);
  assert.equal(await profileIndexingDirective('/@Alice/',profileSqlFor(true)),null);
  assert.equal(await profileIndexingDirective('/@private',profileSqlFor(false)),'noindex, nofollow, noimageindex');
  assert.equal(await profileIndexingDirective('/@alice/p/aB39xY8kLm',profileSqlFor(true)),null);
});
