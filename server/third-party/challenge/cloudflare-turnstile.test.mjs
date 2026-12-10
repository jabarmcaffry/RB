import assert from 'node:assert/strict';
import test from 'node:test';
import {verifyCloudflareTurnstile} from './cloudflare-turnstile.mjs';

test('Cloudflare adapter serializes credentials and normalizes a successful response', async () => {
  let captured;
  const result = await verifyCloudflareTurnstile({secret: 'secret', token: 'response-token', fetchImpl: async (url, init) => {
    captured = {url, init};
    return Response.json({success: true, action: 'login', hostname: 'www.rebur.test'});
  }});
  assert.equal(captured.url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(new URLSearchParams(captured.init.body).get('secret'), 'secret');
  assert.equal(new URLSearchParams(captured.init.body).get('response'), 'response-token');
  assert.deepEqual(result, {available: true, success: true, action: 'login', hostname: 'www.rebur.test'});
});

test('Cloudflare adapter reports provider failures without applying app policy', async () => {
  assert.deepEqual(await verifyCloudflareTurnstile({secret: 'secret', token: 'response-token', fetchImpl: async () => new Response('', {status: 502})}), {available: false});
  assert.deepEqual(await verifyCloudflareTurnstile({secret: 'secret', token: 'response-token', fetchImpl: async () => { throw new Error('network down'); }}), {available: false});
});
