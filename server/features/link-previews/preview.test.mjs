import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { clearPreviewCache, fetchPreview, firstLinkIn, isPublicAddress, parsePreview, previewForUrl } from './preview.mjs';

test('firstLinkIn finds the first link and drops trailing punctuation', () => {
  assert.equal(firstLinkIn('Read this: https://example.com/a?b=1, it is good.'), 'https://example.com/a?b=1');
  assert.equal(firstLinkIn('(see https://example.com/page)'), 'https://example.com/page');
  assert.equal(firstLinkIn('no links here'), null);
  assert.equal(firstLinkIn('ftp://example.com/file'), null);
});

test('isPublicAddress rejects private, loopback and link-local ranges', () => {
  for (const address of ['127.0.0.1', '10.0.0.5', '172.16.4.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) assert.equal(isPublicAddress(address), false, address);
  for (const address of ['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111']) assert.equal(isPublicAddress(address), true, address);
});

test('parsePreview reads Open Graph data, resolves images, and drops insecure images', () => {
  const html = `<html><head><title>Fallback</title>
    <meta property="og:title" content="Rebur &amp; friends">
    <meta property="og:description" content="A short   description">
    <meta property="og:image" content="/img/card.png">
    <meta property="og:site_name" content="Rebur Blog"></head><body></body></html>`;
  const preview = parsePreview(html, 'https://www.example.com/post/1');
  assert.deepEqual(preview, { url: 'https://www.example.com/post/1', title: 'Rebur & friends', description: 'A short description', image: 'https://www.example.com/img/card.png', siteName: 'Rebur Blog', domain: 'example.com' });
  const insecure = parsePreview('<meta property="og:title" content="T"><meta property="og:image" content="http://cdn.example.com/a.png">', 'https://example.com/');
  assert.equal(insecure.image, null);
  assert.equal(parsePreview('<html><head></head></html>', 'https://example.com/'), null);
  assert.equal(parsePreview('<title>Only a title</title>', 'https://example.com/'), null);
});

function server(handler) {
  return new Promise(resolve => { const instance = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(instance)); });
}

test('fetchPreview never connects to private addresses by default', async () => {
  let hit = false;
  const instance = await server((request, response) => { hit = true; response.setHeader('content-type', 'text/html'); response.end('<meta property="og:title" content="Secret">'); });
  try {
    assert.equal(await fetchPreview(`http://127.0.0.1:${instance.address().port}/`), null);
    assert.equal(await fetchPreview('http://localhost/'), null);
    assert.equal(await fetchPreview('http://user:pass@example.com/'), null);
    assert.equal(hit, false);
  } finally { instance.close(); }
});

test('fetchPreview follows a redirect, enforces html, and limits what it reads', async () => {
  const instance = await server((request, response) => {
    if (request.url === '/old') { response.statusCode = 302; response.setHeader('location', '/final'); response.end(); return; }
    if (request.url === '/final') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end('<html><head><meta property="og:title" content="Landed"><meta property="og:description" content="Via redirect"></head></html>'); return; }
    if (request.url === '/json') { response.setHeader('content-type', 'application/json'); response.end('{"a":1}'); return; }
    if (request.url === '/loop') { response.statusCode = 302; response.setHeader('location', '/loop'); response.end(); return; }
    response.statusCode = 404; response.end();
  });
  const base = `http://127.0.0.1:${instance.address().port}`;
  try {
    const preview = await fetchPreview(`${base}/old`, { allowPrivateNetwork: true });
    assert.equal(preview.title, 'Landed');
    assert.equal(preview.url, `${base}/final`);
    assert.equal(await fetchPreview(`${base}/json`, { allowPrivateNetwork: true }), null);
    assert.equal(await fetchPreview(`${base}/loop`, { allowPrivateNetwork: true }), null);
    assert.equal(await fetchPreview(`${base}/missing`, { allowPrivateNetwork: true }), null);
  } finally { instance.close(); }
});

test('previewForUrl caches results, including misses', async () => {
  clearPreviewCache();
  let calls = 0;
  const fetcher = async () => { calls += 1; return { title: 'Cached' }; };
  await previewForUrl('https://example.com/cached', { fetcher });
  await previewForUrl('https://example.com/cached', { fetcher });
  assert.equal(calls, 1);
  let misses = 0;
  const missing = async () => { misses += 1; return null; };
  await previewForUrl('https://example.com/none', { fetcher: missing });
  await previewForUrl('https://example.com/none', { fetcher: missing });
  assert.equal(misses, 1);
});
