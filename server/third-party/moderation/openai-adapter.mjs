import OpenAI from 'openai';

let client;

/** Call OpenAI Moderation and translate its SDK response to the app moderation result. */
export async function moderateWithOpenAI(input, {
  apiKey = process.env.OPENAI_API_KEY,
  model = process.env.OPENAI_MODERATION_MODEL || 'omni-moderation-latest',
  clientFactory,
} = {}) {
  if (!apiKey) throw Object.assign(new Error('OpenAI Moderation is not configured; the safety check remains unresolved'), {code: 'openai_unavailable'});
  const openai = clientFactory
    ? clientFactory({apiKey, timeout: 15_000, maxRetries: 1})
    : (client ??= new OpenAI({apiKey, timeout: 15_000, maxRetries: 1}));
  const response = await openai.moderations.create({model, input});
  const result = response.results?.[0];
  if (!result) throw Object.assign(new Error('OpenAI Moderation returned no result'), {code: 'invalid_detector_response'});
  return {provider: 'openai', model: response.model, flagged: result.flagged, categories: result.categories, scores: result.category_scores};
}
