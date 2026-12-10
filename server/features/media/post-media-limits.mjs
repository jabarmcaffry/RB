import limits from '../../../src/shared/runtime/content-limits.json' with {type:'json'};

export const MAX_POST_MEDIA=limits.publicPostMediaItems;
export const MAX_POST_VIDEOS=limits.publicPostVideos;

export function postMediaLimitError(attachments){
  if(attachments.length>MAX_POST_MEDIA)return `A post can include up to ${MAX_POST_MEDIA} media items.`;
  if(attachments.filter(item=>item?.kind==='video').length>MAX_POST_VIDEOS)
    return 'A post can include no more than one video.';
  return null;
}
