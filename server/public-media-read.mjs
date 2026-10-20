import { database } from './db.mjs';
import { publicSession } from './public-auth.mjs';
import { approvedBucket, presignPrivateRead } from './storage.mjs';

export async function readPublicMedia(request, id) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({error:'Media not found'}, {status:404});
  let viewer=null; try { viewer=await publicSession(request); } catch {}
  const rows=await database()`select m.approved_key from media_assets m join public_post_media pm on pm.media_id=m.id join public_posts p on p.id=pm.post_id join user_accounts a on a.id=p.account_id join public_profiles profile on profile.account_id=a.id where m.id=${id} and m.state='published' and m.approved_key is not null and p.publication_state='published' and a.status in ('active','warned') and a.email_verified_at is not null and ((not profile.private_account and p.audience='everyone') or (${viewer?.id||null}::uuid is not null and (p.account_id=${viewer?.id||null}::uuid or exists(select 1 from public_follows f where f.requester_id=${viewer?.id||null}::uuid and f.recipient_id=p.account_id)))) and not exists(select 1 from public_blocks b where ${viewer?.id||null}::uuid is not null and ((b.blocker_id=${viewer?.id||null}::uuid and b.blocked_id=p.account_id) or (b.blocker_id=p.account_id and b.blocked_id=${viewer?.id||null}::uuid))) limit 1`;
  if(!rows.length)return Response.json({error:'Media not found'}, {status:404,headers:{'cache-control':'no-store'}});
  return Response.redirect(await presignPrivateRead(approvedBucket(),rows[0].approved_key),302);
}

export async function readPublicMediaThumbnail(request,id){
  if(!/^[0-9a-f-]{36}$/i.test(id))return Response.json({error:'Media thumbnail not found'},{status:404});
  let viewer=null;try{viewer=await publicSession(request);}catch{}
  const rows=await database()`select m.poster_key from media_assets m join public_post_media pm on pm.media_id=m.id join public_posts p on p.id=pm.post_id join user_accounts a on a.id=p.account_id join public_profiles profile on profile.account_id=a.id where m.id=${id} and m.content_type like 'video/%' and m.state='published' and m.poster_key is not null and p.publication_state='published' and a.status in ('active','warned') and a.email_verified_at is not null and ((not profile.private_account and p.audience='everyone') or (${viewer?.id||null}::uuid is not null and (p.account_id=${viewer?.id||null}::uuid or exists(select 1 from public_follows f where f.requester_id=${viewer?.id||null}::uuid and f.recipient_id=p.account_id)))) and not exists(select 1 from public_blocks b where ${viewer?.id||null}::uuid is not null and ((b.blocker_id=${viewer?.id||null}::uuid and b.blocked_id=p.account_id) or (b.blocker_id=p.account_id and b.blocked_id=${viewer?.id||null}::uuid))) limit 1`;
  if(!rows.length)return Response.json({error:'Media thumbnail not found'},{status:404,headers:{'cache-control':'no-store'}});
  return Response.redirect(await presignPrivateRead(approvedBucket(),rows[0].poster_key),302);
}
