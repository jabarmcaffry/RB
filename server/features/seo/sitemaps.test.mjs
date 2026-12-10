import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {buildPublicSitemap,handlePublicSitemap} from './sitemaps.mjs';

test('public sitemap contains official Rebur pages only',async()=>{
  const body=await buildPublicSitemap({origin:'https://www.rebur.test/path'});
  assert.match(body,/<loc>https:\/\/www\.rebur\.test\/<\/loc>/);
  assert.match(body,/<loc>https:\/\/www\.rebur\.test\/terms<\/loc>/);
  assert.match(body,/<loc>https:\/\/www\.rebur\.test\/privacy<\/loc>/);
  assert.match(body,/<loc>https:\/\/www\.rebur\.test\/guidelines<\/loc>/);
  assert.equal((body.match(/<url>/g)||[]).length,4);
  assert.doesNotMatch(body,/@|\/p\/|\/help/);

  const response=await handlePublicSitemap(new Request('https://www.rebur.test/sitemaps.xml'),{origin:'https://www.rebur.test'});
  assert.equal(response.headers.get('content-type'),'application/xml; charset=utf-8');
  assert.equal(response.status,200);
  const robots=await readFile(new URL('../../../public/robots.txt',import.meta.url),'utf8');
  assert.match(robots,/^Sitemap: https:\/\/www\.rebur\.net\/sitemaps\.xml$/m);
});
