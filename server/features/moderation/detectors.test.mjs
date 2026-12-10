import test from 'node:test';
import assert from 'node:assert/strict';
import { moderateTextAndImages, runGoogleContentSafety, runCsaiMatch } from './detectors.mjs';

test('restricted material is refused before any general moderation request', async () => {
  await assert.rejects(moderateTextAndImages('sensitive input', { restricted: true }), error => error.code === 'restricted_provider_prohibited');
});

test('OpenAI moderation fails closed when its server key is absent', async () => {
  const prior = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try { await assert.rejects(moderateTextAndImages('ordinary text'), error => error.code === 'openai_unavailable'); }
  finally { if (prior !== undefined) process.env.OPENAI_API_KEY = prior; }
});

test('unapproved Google and CSAI integrations never create passing results', async () => {
  const google = process.env.GOOGLE_CONTENT_SAFETY_CREDENTIALS;
  const csai = process.env.CSAI_MATCH_ENDPOINT;
  delete process.env.GOOGLE_CONTENT_SAFETY_CREDENTIALS;
  delete process.env.CSAI_MATCH_ENDPOINT;
  try {
    await assert.rejects(runGoogleContentSafety(), error => error.code === 'google_unavailable');
    await assert.rejects(runCsaiMatch(), error => error.code === 'csai_unavailable');
  } finally {
    if (google !== undefined) process.env.GOOGLE_CONTENT_SAFETY_CREDENTIALS = google;
    if (csai !== undefined) process.env.CSAI_MATCH_ENDPOINT = csai;
  }
});
