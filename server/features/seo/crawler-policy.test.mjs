import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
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

test('Terms, Privacy, and Guidelines pages are noindex but remain public routes',()=>{
  for(const path of ['/terms','/privacy','/guidelines','/terms/']){
    assert.equal(privateAppPath(path),false,path);
    assert.equal(crawlerDirective(path),'noindex, nofollow, noimageindex, noai, noimageai',path);
  }
});

test('only AI search and user-requested fetch crawlers are allowed; all others inherit the wildcard block',async()=>{
  const robots=await readFile(new URL('../../../public/robots.txt',import.meta.url),'utf8');
  const rulesFor=agent=>robots.split(/(?=^User-agent: )/m).find(group=>group.startsWith(`User-agent: ${agent}\n`));
  for(const agent of ['OAI-SearchBot','ChatGPT-User','Claude-SearchBot','Claude-User','Perplexity-User','DuckAssistBot','PerplexityBot','Meta-WebIndexer','Meta-ExternalFetcher']){
    const rules=rulesFor(agent);
    assert.ok(rules,`${agent} has an explicit robots.txt group`);
    assert.match(rules,/^Allow: \/$/m,`${agent} can fetch public pages`);
    assert.match(rules,/^Disallow: \/search$/m,`${agent} cannot crawl search results`);
  }
  for(const agent of ['GPTBot','ClaudeBot','anthropic-ai','Google-Extended','GoogleOther','Applebot-Extended','CCBot','Bytespider','Meta-ExternalAgent','cohere-ai']){
    assert.equal(rulesFor(agent),undefined,`${agent} inherits the wildcard block without a redundant group`);
  }
  assert.match(rulesFor('*'),/^Disallow: \/$/m,'unlisted crawlers remain blocked');
});
