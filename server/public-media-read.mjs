import { database } from './db.mjs';
import { publicSession } from './public-auth.mjs';
import { approvedBucket, presignPrivateRead } from './storage.mjs';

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
      and a.status in ('active','warned') and a.email_verified_at is not null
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
  const rows=await (dependencies.sql||database())`select m.approved_key from media_assets m join public_post_media pm on pm.media_id=m.id join public_posts p on p.id=pm.post_id join user_accounts a on a.id=p.account_id join public_profiles profile on profile.account_id=a.id where m.id=${id} and m.state='published' and m.approved_key is not null and p.publication_state='published' and not exists(select 1 from moderation_cases c where c.media_id=m.id and c.restricted and c.status<>'resolved') and a.status in ('active','warned') and a.email_verified_at is not null and ((not profile.private_account and p.audience='everyone') or (${viewer?.id||null}::uuid is not null and (p.account_id=${viewer?.id||null}::uuid or exists(select 1 from public_follows f where f.requester_id=${viewer?.id||null}::uuid and f.recipient_id=p.account_id)))) and not exists(select 1 from public_blocks b where ${viewer?.id||null}::uuid is not null and ((b.blocker_id=${viewer?.id||null}::uuid and b.blocked_id=p.account_id) or (b.blocker_id=p.account_id and b.blocked_id=${viewer?.id||null}::uuid))) limit 1`;
  if(!rows.length)return Response.json({error:'Media not found'}, {status:404,headers:{'cache-control':'no-store'}});
  return servingRedirect(rows[0].approved_key,dependencies.sign);
}

export async function readPublicMediaThumbnail(request,id,dependencies={}){
  if(!/^[0-9a-f-]{36}$/i.test(id))return Response.json({error:'Media thumbnail not found'},{status:404});
  let viewer=null;try{viewer=await (dependencies.session||publicSession)(request);}catch{}
  const rows=await (dependencies.sql||database())`select m.poster_key from media_assets m join public_post_media pm on pm.media_id=m.id join public_posts p on p.id=pm.post_id join user_accounts a on a.id=p.account_id join public_profiles profile on profile.account_id=a.id where m.id=${id} and m.content_type like 'video/%' and m.state='published' and m.poster_key is not null and p.publication_state='published' and not exists(select 1 from moderation_cases c where c.media_id=m.id and c.restricted and c.status<>'resolved') and a.status in ('active','warned') and a.email_verified_at is not null and ((not profile.private_account and p.audience='everyone') or (${viewer?.id||null}::uuid is not null and (p.account_id=${viewer?.id||null}::uuid or exists(select 1 from public_follows f where f.requester_id=${viewer?.id||null}::uuid and f.recipient_id=p.account_id)))) and not exists(select 1 from public_blocks b where ${viewer?.id||null}::uuid is not null and ((b.blocker_id=${viewer?.id||null}::uuid and b.blocked_id=p.account_id) or (b.blocker_id=p.account_id and b.blocked_id=${viewer?.id||null}::uuid))) limit 1`;
  if(!rows.length)return Response.json({error:'Media thumbnail not found'},{status:404,headers:{'cache-control':'no-store'}});
  return servingRedirect(rows[0].poster_key,dependencies.sign);
}

async function servingRedirect(key,sign=key=>presignPrivateRead(approvedBucket(),key)){
  return new Response(null,{status:302,headers:{location:await sign(key),'cache-control':'private, no-store','x-robots-tag':'noindex, nofollow, noimageindex'}});
}
