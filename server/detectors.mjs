import OpenAI from 'openai';

let openai;
export async function moderateTextAndImages(input, { restricted = false } = {}) {
  if (restricted) throw Object.assign(new Error('Restricted child-safety material must never be submitted to the general moderation API'), { code: 'restricted_provider_prohibited' });
  if (!process.env.OPENAI_API_KEY) throw Object.assign(new Error('OpenAI Moderation is not configured; the safety check remains unresolved'), { code: 'openai_unavailable' });
  openai ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 15_000, maxRetries: 1 });
  const response = await openai.moderations.create({ model: process.env.OPENAI_MODERATION_MODEL || 'omni-moderation-latest', input });
  const result = response.results?.[0];
  if (!result) throw Object.assign(new Error('OpenAI Moderation returned no result'), { code: 'invalid_detector_response' });
  return { provider: 'openai', model: response.model, flagged: result.flagged, categories: result.categories, scores: result.category_scores };
}

export async function runGoogleContentSafety() {
  if (!process.env.GOOGLE_CONTENT_SAFETY_CREDENTIALS) throw Object.assign(new Error('Google Content Safety approval and credentials are pending; this required check remains unresolved'), { code: 'google_unavailable' });
  throw Object.assign(new Error('Google Content Safety adapter is not configured for an approved API contract'), { code: 'google_adapter_unavailable' });
}

export async function runCsaiMatch() {
  if (!process.env.CSAI_MATCH_ENDPOINT) throw Object.assign(new Error('CSAI Match is not configured; no match result is available'), { code: 'csai_unavailable' });
  throw Object.assign(new Error('CSAI Match requires the approved service contract and credentials'), { code: 'csai_adapter_unavailable' });
}
