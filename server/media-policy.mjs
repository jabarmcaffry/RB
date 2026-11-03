import features from '../src/features.json' with {type:'json'};

export function publicUploadPause(pathname,method,enabled=features.publicMediaUploads) {
  if(enabled||method!=='POST'||!(pathname==='/api/media/uploads'||pathname.startsWith('/api/media/uploads/')))return null;
  return Response.json({error:'Media uploads are paused. You can still publish text posts.',code:'media_uploads_paused'},{status:503,headers:{'cache-control':'no-store'}});
}

export function hasPausedAttachments(data,enabled=features.publicMediaUploads) {
  return !enabled && (Array.isArray(data.attachments)&&data.attachments.length>0||Array.isArray(data.contentBlocks)&&data.contentBlocks.some(block=>block?.type==='media'));
}
