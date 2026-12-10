import assert from 'node:assert/strict';
import test from 'node:test';
import {moderateWithOpenAI} from './openai-adapter.mjs';

test('OpenAI adapter normalizes moderation output and keeps provider details at the edge', async () => {
  let factoryOptions, request;
  const result = await moderateWithOpenAI([{type: 'text', text: 'sample'}], {
    apiKey: 'test-key', model: 'test-moderation-model',
    clientFactory: options => {
      factoryOptions = options;
      return {moderations: {create: async payload => {
        request = payload;
        return {model: 'test-moderation-model', results: [{flagged: false, categories: {violence: false}, category_scores: {violence: 0.01}}]};
      }}};
    },
  });
  assert.deepEqual(factoryOptions, {apiKey: 'test-key', timeout: 15_000, maxRetries: 1});
  assert.deepEqual(request, {model: 'test-moderation-model', input: [{type: 'text', text: 'sample'}]});
  assert.deepEqual(result, {provider: 'openai', model: 'test-moderation-model', flagged: false, categories: {violence: false}, scores: {violence: 0.01}});
});

test('OpenAI adapter rejects provider responses with no moderation result', async () => {
  await assert.rejects(moderateWithOpenAI('sample', {
    apiKey: 'test-key', clientFactory: () => ({moderations: {create: async () => ({results: []})}}),
  }), error => error.code === 'invalid_detector_response');
});
