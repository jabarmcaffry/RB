import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyData,type Post} from '../../domain/model';
import {storyTitle,topStories,trendingTerms} from './explore';

const now=Date.UTC(2026,11,23,12);
const post=(id:string,author:string,text:string,extra:Partial<Post>={}):Post=>({id,author,text,topic:'',created:now-3_600_000,...extra});

test('trends need two different authors and skip private posts',()=>{
  const data={...emptyData(),posts:[post('1','a','Pottery is relaxing #clay'),post('2','a','More pottery'),post('3','b','Gardening #clay'),post('4','c','secret gardening',{audience:'private'})]};
  assert.deepEqual(trendingTerms(data,now).map(t=>t.term),['#clay']);
});

test('stories rank by engagement and never include private posts',()=>{
  const data={...emptyData(),posts:[post('quiet','a','Quiet'),post('busy','b','Busy'),post('hidden','c','Hidden',{audience:'private'})],likes:{busy:['x','y']}};
  assert.deepEqual(topStories(data,now).map(s=>s.post.id),['busy','quiet']);
});

test('story titles use the first line without links',()=>{
  assert.equal(storyTitle('\nHello https://example.com\nMore'),'Hello');
});
