import test from 'node:test';
import assert from 'node:assert/strict';
import {crawlerDirective,privateAppPath} from './crawler-policy.mjs';

test('generic landing pages remain crawlable but opt out of AI training and image AI',()=>{
  assert.equal(privateAppPath('/'),false);
  assert.equal(crawlerDirective('/'),'noai, noimageai');
});

test('direct public profiles and posts remain indexable with AI opt-out',()=>{
  for(const path of ['/@maya','/@maya/p/00000000-0000-0000-0000-000000000000']){
    assert.equal(privateAppPath(path),false,path);
    assert.equal(crawlerDirective(path),'noai, noimageai',path);
  }
});

test('search results, personalized app, and API surfaces are not indexable',()=>{
  for(const path of ['/search','/for-you','/notifications','/api/posts']){
    assert.equal(privateAppPath(path),true,path);
    assert.equal(crawlerDirective(path),'noindex, nofollow, noimageindex, noai, noimageai',path);
  }
});
