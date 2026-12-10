import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,feedEntries} from '../../domain/model';
import {personalizedFeed} from './ranking';
import {searchPosts,surpriseCandidates} from './search';
import {indexingDirective} from '../../domain/settings';

test('cached public-interest results remain searchable without entering feeds or Surprise Me',()=>{
  const data=structuredClone(seed);data.current='maya';data.replies=[];
  data.posts=[
    {id:'ordinary',author:'sam',text:'What daily habit makes a difference?',topic:'',created:Date.now()},
    {id:'limited',author:'maya',text:'What happened at the protest today?',topic:'',created:Date.now(),searchOnly:true},
    {id:'quote',author:'sam',text:'What did the protest mean?',topic:'',created:Date.now(),quotedPost:'limited'},
  ];
  assert.deepEqual(feedEntries(data).map(item=>item.post.id),['ordinary']);
  assert.deepEqual(personalizedFeed(data).map(item=>item.id),['ordinary']);
  assert.ok(surpriseCandidates(data).every(text=>!text.includes('protest')));
  assert.ok(searchPosts(data,'protest').some(item=>item.id==='limited'));
  assert.equal(indexingDirective(data,'maya',data.posts[1]),'noindex, nofollow, noimageindex');
});
