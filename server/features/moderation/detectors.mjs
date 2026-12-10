import {moderateWithOpenAI} from '../../infrastructure/moderation.mjs';

export async function moderateTextAndImages(input, { restricted = false } = {}) {
  if (restricted) throw Object.assign(new Error('Restricted child-safety material must never be submitted to the general moderation API'), { code: 'restricted_provider_prohibited' });
  return moderateWithOpenAI(input);
}
