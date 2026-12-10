import test from 'node:test';
import assert from 'node:assert/strict';
import { moderateTextAndImages } from './detectors.mjs';

test('restricted material is refused before any general moderation request', async () => {
  await assert.rejects(moderateTextAndImages('sensitive input', { restricted: true }), error => error.code === 'restricted_provider_prohibited');
});

test('OpenAI moderation fails closed when its server key is absent', async () => {
  const prior = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try { await assert.rejects(moderateTextAndImages('ordinary text'), error => error.code === 'openai_unavailable'); }
  finally { if (prior !== undefined) process.env.OPENAI_API_KEY = prior; }
});
