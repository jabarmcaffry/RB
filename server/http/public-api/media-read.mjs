import { database } from '../../infrastructure/database.mjs';
import { publicSession } from './auth.mjs';
import { approvedBucket, presignPrivateRead, readApprovedObject } from '../../infrastructure/object-storage.mjs';
import { adminSession } from '../../features/admin/auth.mjs';
import { hlsRelativeObjectKey, isHlsMasterKey } from '../../features/media/hls-objects.mjs';

export async function readProfilePhoto(request,id,dependencies={}){
  if(!/^[0-9a-f-]{36}$/i.test(id))return new Response(null,{status:404});
  const sql=dependencies.sql||database(), session=dependencies.session||publicSession;
  let viewer=null;
  try{viewer=await session(request);}catch{}
  const viewerId=viewer?.id??null;
  const [photo]=await sql`
    select m.approved_key
    from media_assets m
    join public_profile_photos photo on photo.avatar_id=m.id and photo.account_id=m.account_id
    join public_profiles p on p.account_id=photo.account_id
    join user_accounts a on a.id=p.account_id
    where m.id=${id} and m.purpose='profile_photo'
      and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null
      and (not p.private_account or a.id=${viewerId}::uuid or exists(
        select 1 from public_follows f where f.requester_id=${viewerId}::uuid and f.recipient_id=a.id
      ))
      and not exists(select 1 from public_blocks b where
        (b.blocker_id=${viewerId}::uuid and b.blocked_id=a.id) or
        (b.blocked_id=${viewerId}::uuid and b.blocker_id=a.id)
      )
  `;
  if(!photo)return new Response(null,{status:404,headers:{'cache-control':'no-store'}});
  const sign=dependencies.sign||((key)=>presignPrivateRead(approvedBucket(),key));
  return new Response(null,{status:302,headers:{location:await sign(photo.approved_key),'cache-control':'private, no-store','x-robots-tag':'noindex, nofollow, noimageindex'}});
}

export async function readPublicMedia(request, id, dependencies={}) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({error:'Media not found'}, {status:404});
  let viewer=null; try { viewer=await (dependencies.session||publicSession)(request); } catch {}
  const rows=await (dependencies.sql||database())`select m.approved_key,p.audience from media_assets m join public_post_media pm on pm.media_id=m.id join public_posts p on p.id=pm.post_id join user_accounts a on a.id=p.account_id join public_profiles profile on profile.account_id=a.id where m.id=${id} and m.state='published' and m.approved_key is not null and p.publication_state='published' and not exists(select 1 from moderation_cases c where c.media_id=m.id and c.restricted and c.status<>'resolved') and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null and ((not profile.private_account and p.audience='everyone') or (${viewer?.id||null}::uuid is not null and (p.account_id=${viewer?.id||null}::uuid or (p.audience<>'private' and exists(select 1 from public_follows f where f.requester_id=${viewer?.id||null}::uuid and f.recipient_id=p.account_id and (p.audience<>'followers' or exists(select 1 from public_follows mutual where mutual.requester_id=p.account_id and mutual.recipient_id=${viewer?.id||null}::uuid))))))) and not exists(select 1 from public_blocks b where ${viewer?.id||null}::uuid is not null and ((b.blocker_id=${viewer?.id||null}::uuid and b.blocked_id=p.account_id) or (b.blocked_id=p.account_id and b.blocker_id=${viewer?.id||null}::uuid))) limit 1`;
  if(!rows.length)return Response.json({error:'Media not found'}, {status:404,headers:{'cache-control':'no-store'}});
  if(isHlsMasterKey(rows[0].approved_key))return hlsRedirect(request,id);
  if(rows[0].audience!=='everyone')return serveRestrictedMedia(request,rows[0].approved_key,dependencies.read);
  return servingRedirect(rows[0].approved_key,dependencies.sign);
}

export async function readPublicMediaHls(request,id,relativePath,dependencies={}){
  if(!/^[0-9a-f-]{36}$/i.test(id))return new Response(null,{status:404,headers:noStore()});
  if(relativePath!=='master.m3u8'&&!/^(?:480p|720p|1080p)\/(?:index\.m3u8|stream\.ts)$/.test(relativePath))return new Response(null,{status:404,headers:noStore()});
  const sql=dependencies.sql||database();
  let viewer=null;try{viewer=await (dependencies.session||publicSession)(request);}catch{}
  const visible=await sql`select m.approved_key from media_assets m join public_post_media pm on pm.media_id=m.id join public_posts p on p.id=pm.post_id join user_accounts a on a.id=p.account_id join public_profiles profile on profile.account_id=a.id where m.id=${id} and m.state='published' and m.approved_key is not null and p.publication_state='published' and not exists(select 1 from moderation_cases c where c.media_id=m.id and c.restricted and c.status<>'resolved') and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null and ((not profile.private_account and p.audience='everyone') or (${viewer?.id||null}::uuid is not null and (p.account_id=${viewer?.id||null}::uuid or (p.audience<>'private' and exists(select 1 from public_follows f where f.requester_id=${viewer?.id||null}::uuid and f.recipient_id=p.account_id and (p.audience<>'followers' or exists(select 1 from public_follows mutual where mutual.requester_id=p.account_id and mutual.recipient_id=${viewer?.id||null}::uuid))))))) and not exists(select 1 from public_blocks b where ${viewer?.id||null}::uuid is not null and ((b.blocker_id=${viewer?.id||null}::uuid and b.blocked_id=p.account_id) or (b.blocked_id=${viewer?.id||null}::uuid and b.blocker_id=p.account_id))) limit 1`;
  let masterKey=visible[0]?.approved_key;
  if(!isHlsMasterKey(masterKey)){
    try{await (dependencies.adminSession||adminSession)(request,['moderator','restricted_reviewer','admin']);}catch{return new Response(null,{status:404,headers:noStore()});}
    const held=await sql`select coalesce(m.approved_key,m.derivative_key) stream_key from media_assets m where m.id=${id} and m.content_type like 'video/%' and m.state in ('held','published') and exists(select 1 from moderation_cases c where c.media_id=m.id and not c.restricted and c.status in ('pending','reviewing','escalated')) and not exists(select 1 from moderation_cases c where c.media_id=m.id and c.restricted and c.status<>'resolved') limit 1`;
    masterKey=held[0]?.stream_key;
  }
  const key=hlsRelativeObjectKey(masterKey,relativePath);
  if(!key)return new Response(null,{status:404,headers:noStore()});
  const playlist=key.endsWith('.m3u8'),range=playlist?undefined:request.headers.get('range')||undefined;
  const headers=new Headers({...noStore(),'content-type':playlist?'application/vnd.apple.mpegurl':'video/mp2t','accept-ranges':'bytes'});
  if(range&&!/^bytes=(?:\d+-\d*|-\d+)$/.test(range))return new Response(null,{status:416,headers});
  let object;
  try{object=await (dependencies.read||readApprovedObject)(key,{range,signal:request.signal});}
  catch(error){const status=error?.$metadata?.httpStatusCode;if(status===404||status===416)return new Response(null,{status,headers});throw error;}
  if(object.ContentLength!==undefined)headers.set('content-length',String(object.ContentLength));
  if(object.ContentRange)headers.set('content-range',object.ContentRange);
  return new Response(object.Body.transformToWebStream(),{status:object.ContentRange?206:200,headers});
}

function hlsRedirect(request,id){return new Response(null,{status:302,headers:{location:new URL(`/api/media/${encodeURIComponent(id)}/hls/master.m3u8`,request.url).toString(),'cache-control':'private, no-store','x-robots-tag':'noindex, nofollow, noimageindex'}});}
function noStore(){return {'cache-control':'private, no-store','x-robots-tag':'noindex, nofollow, noimageindex','x-content-type-options':'nosniff'};}

export async function readPublicMediaThumbnail(request,id,dependencies={}){
  if(!/^[0-9a-f-]{36}$/i.test(id))return Response.json({error:'Media thumbnail not found'},{status:404});
  let viewer=null;try{viewer=await (dependencies.session||publicSession)(request);}catch{}
  const rows=await (dependencies.sql||database())`select m.poster_key,p.audience from media_assets m join public_post_media pm on pm.media_id=m.id join public_posts p on p.id=pm.post_id join user_accounts a on a.id=p.account_id join public_profiles profile on profile.account_id=a.id where m.id=${id} and m.content_type like 'video/%' and m.state='published' and m.poster_key is not null and p.publication_state='published' and not exists(select 1 from moderation_cases c where c.media_id=m.id and c.restricted and c.status<>'resolved') and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null and ((not profile.private_account and p.audience='everyone') or (${viewer?.id||null}::uuid is not null and (p.account_id=${viewer?.id||null}::uuid or (p.audience<>'private' and exists(select 1 from public_follows f where f.requester_id=${viewer?.id||null}::uuid and f.recipient_id=p.account_id and (p.audience<>'followers' or exists(select 1 from public_follows mutual where mutual.requester_id=p.account_id and mutual.recipient_id=${viewer?.id||null}::uuid))))))) and not exists(select 1 from public_blocks b where ${viewer?.id||null}::uuid is not null and ((b.blocker_id=${viewer?.id||null}::uuid and b.blocked_id=p.account_id) or (b.blocker_id=p.account_id and b.blocked_id=${viewer?.id||null}::uuid))) limit 1`;
  if(!rows.length)return Response.json({error:'Media thumbnail not found'},{status:404,headers:{'cache-control':'no-store'}});
  if(rows[0].audience!=='everyone')return serveRestrictedMedia(request,rows[0].poster_key,dependencies.read);
  return servingRedirect(rows[0].poster_key,dependencies.sign);
}

async function servingRedirect(key,sign=key=>presignPrivateRead(approvedBucket(),key)){
  return new Response(null,{status:302,headers:{location:await sign(key),'cache-control':'private, no-store','x-robots-tag':'noindex, nofollow, noimageindex'}});
}

async function serveRestrictedMedia(request,key,read=readApprovedObject){
  // Serve bytes from the authenticated route so a storage URL cannot be reused by another viewer.
  const range=request.headers.get('range')||undefined;
  const headers=new Headers({
    'cache-control':'private, no-store',
    'x-robots-tag':'noindex, nofollow, noimageindex',
    'x-content-type-options':'nosniff',
    'accept-ranges':'bytes',
  });
  if(range&&!/^bytes=(?:\d+-\d*|-\d+)$/.test(range))return new Response(null,{status:416,headers});
  let object;
  try{
    object=await read(key,{range,signal:request.signal});
  }catch(error){
    const status=error?.$metadata?.httpStatusCode;
    if(status===404||status===416)return new Response(null,{status,headers});
    throw error;
  }
  headers.set('content-type',object.ContentType||'application/octet-stream');
  if(object.ContentLength!==undefined)headers.set('content-length',String(object.ContentLength));
  if(object.ContentRange)headers.set('content-range',object.ContentRange);
  return new Response(object.Body.transformToWebStream(),{status:object.ContentRange?206:200,headers});
}
