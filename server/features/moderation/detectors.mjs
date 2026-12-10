import {moderateWithOpenAI} from '../../infrastructure/moderation.mjs';

export async function moderateTextAndImages(input, { restricted = false } = {}) {
  if (restricted) throw Object.assign(new Error('Restricted child-safety material must never be submitted to the general moderation API'), { code: 'restricted_provider_prohibited' });
  return moderateWithOpenAI(input);
}

export async function runGoogleContentSafety() {
  if (!process.env.GOOGLE_CONTENT_SAFETY_CREDENTIALS) throw Object.assign(new Error('Google Content Safety approval and credentials are pending; this required check remains unresolved'), { code: 'google_unavailable' });
  throw Object.assign(new Error('Google Content Safety adapter is not configured for an approved API contract'), { code: 'google_adapter_unavailable' });
}

export async function runCsaiMatch() {
  if (!process.env.CSAI_MATCH_ENDPOINT) throw Object.assign(new Error('CSAI Match is not configured; no match result is available'), { code: 'csai_unavailable' });
  throw Object.assign(new Error('CSAI Match requires the approved service contract and credentials'), { code: 'csai_adapter_unavailable' });
}
