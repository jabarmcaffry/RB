import features from './features.json';
import limits from './content-limits.json';

export const LOCAL_PREFIX = '/local';
declare const __REBUR_LOCAL_TESTING_ENABLED__:boolean;
export const LOCAL_TESTING_ENABLED = typeof __REBUR_LOCAL_TESTING_ENABLED__ !== 'undefined' && __REBUR_LOCAL_TESTING_ENABLED__;
export const PUBLIC_MEDIA_UPLOADS_ENABLED = features.publicMediaUploads;
export const MAX_POST_MEDIA = limits.publicPostMediaItems;
export const MAX_POST_VIDEOS = limits.publicPostVideos;
export const MAX_POST_VIDEO_DURATION_SECONDS = limits.publicPostVideoMaxDurationSeconds;
export const MAX_POST_IMAGE_BYTES = limits.publicPostImageMaxBytes;
export const MAX_POST_VIDEO_BYTES = limits.publicPostVideoMaxBytes;

export function isLocalPath(pathname: string): boolean {
  return pathname === LOCAL_PREFIX || pathname.startsWith(`${LOCAL_PREFIX}/`);
}

export function isLocalMode(): boolean {
  return typeof window !== 'undefined' && isLocalPath(window.location.pathname);
}

export function postCharacterLimit(local = isLocalMode()): number {
  return local ? limits.localPostCharacters : limits.publicPostCharacters;
}

export function isPublicServer(): boolean {
  return typeof window !== 'undefined' && !isLocalMode() && window.location.hostname !== 'admin.rebur.co';
}

// All public-client requests pass through this boundary, including settings and auth.
// Reject before invoking fetch so a forgotten local branch cannot contact live services.
export const appFetch: typeof fetch = async (input, init) => {
  if (isLocalMode()) throw new Error('This action needs the live app. Local testing never connects to Rebur services.');
  return globalThis.fetch(input, init);
};
