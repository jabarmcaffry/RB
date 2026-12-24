import {postReceipt} from '../../features/submissions/receipts.mjs';
import { randomUUID } from 'node:crypto';
import { database } from '../../infrastructure/database.mjs';
import {publicSession} from './auth.mjs';
import {rateLimit} from '../../features/auth/rate-limit.mjs';
import { deliverActivityNotification as deliverNotification } from '../../features/notifications/delivery.mjs';
import { moderateTextAndImages } from '../../features/moderation/detectors.mjs';
import {hasPausedAttachments,publishPostMediaBeforeReview,publishPostContentBeforeReview} from '../../features/media/media-policy.mjs';
import {publishPostForReview} from '../../features/posts/publication.mjs';
import limits from '../../../src/shared/runtime/content-limits.json' with {type:'json'};
import {discoveryOptions,discoveryPage} from '../../features/discovery/discovery.mjs';
import {postMediaLimitError} from '../../features/media/post-media-limits.mjs';
import {verifyTurnstile} from '../../infrastructure/challenge-verification.mjs';
import {approvedBucket,deleteObject,quarantineBucket} from '../../infrastructure/object-storage.mjs';
import {deleteHlsObjects} from '../../features/media/hls-objects.mjs';
import {generatePublicId,insertWithPublicIdRetry} from '../../features/posts/public-ids.mjs';

const MAX_POST_CHARS=limits.publicPostCharacters;

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function notify(sql,recipient,actor,targetId,kind,text,setting){await deliverNotification(recipient,actor,'post',targetId,kind,text,setting);}

export async function listPublicPosts(request,dependencies={}){
  const options=discoveryOptions(new URL(request.url)),{limit,tsquery,following,postId,authorId,audience,cursor}=options;
  if(options.query)await (dependencies.verifyTurnstile||verifyTurnstile)(request,request.headers.get('cf-turnstile-response'),'search');
  const sql=dependencies.sql||database(),session=dependencies.session||publicSession;
  let viewer=null;try{viewer=await session(request);}catch{}
  const rows=await sql`
    with viewer as (select ${viewer?.id||null}::uuid as id)
    select
      p.id,
      p.short_id,
      to_char((case when ${following}::boolean then p.created_at else coalesce(p.published_at,p.created_at) end) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_at,
      search_score.search_rank,
      p.body as text,
      (p.search_only or coalesce(qp.search_only,false) or coalesce(qrp.search_only,false)) as search_only,
      p.content_blocks,
      p.quoted_post_id as quoted_post,
      p.quoted_reply_id as quoted_reply,
      case when qr.id is null then null else jsonb_build_object('id',qr.id,'short_id',qr.short_id,'post',qr.post_id,'text',qr.body,'author',qra.id,'username',qra.username,'name',qra.display_name,'verified',qra.profile_verified_at is not null,'avatar_id',(select avatar_id from public_profile_photos where account_id=qra.id),'created',qr.created_at,'edited',(qr.edited_at is not null)) end as quoted_reply_data,
      case when qp.id is null or (qp.body='' and (qp.quoted_post_id is not null or qp.quoted_reply_id is not null) and not exists(select 1 from public_post_media pm0 where pm0.post_id=qp.id)) then null else jsonb_build_object('id',qp.id,'short_id',qp.short_id,'search_only',qp.search_only,'text',qp.body,'author',qa.id,'username',qa.username,'name',qa.display_name,'verified',qa.profile_verified_at is not null,'avatar_id',(select avatar_id from public_profile_photos where account_id=qa.id),'created',qp.created_at,'ai',qp.ai_assisted,'audience',qp.audience,'edited',(qp.edited_at is not null),'privateAccount',(select private_account from public_profiles where account_id=qp.account_id),'content_blocks',qp.content_blocks,'attachments',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',pm.display_name,'alt',pm.alt_text,'kind',case when m.content_type like 'video/%' then 'video' else 'image' end,'position',pm.position,'state',m.state,'posterUrl',case when m.poster_key is not null then '/api/media/'||m.id::text||'/thumbnail' else null end,'hls',coalesce(m.approved_key like '%/master.m3u8',false)) order by pm.position),'[]'::jsonb) from public_post_media pm join media_assets m on m.id=pm.media_id where pm.post_id=qp.id and m.state='published')) end as quoted_post_data,
      p.account_id as author,
      a.username,
      a.display_name as name,
      (a.profile_verified_at is not null) as verified,
      (select avatar_id from public_profile_photos where account_id=a.id) as avatar_id,
      p.audience,
      profile.private_account,
      case when p.account_id=v.id then p.publication_state else 'published' end as publication_state,
      coalesce(media_data.attachments,'[]'::jsonb) as attachments,
      p.ai_assisted as ai,
      (p.edited_at is not null) as edited,
      p.created_at,
      (select count(*)::int from public_post_likes l where l.post_id=p.id) as like_count,
      (select count(*)::int from public_post_likes l where l.post_id=p.id and l.account_id<>p.account_id) as ranking_like_count,
      (v.id is not null and exists(select 1 from public_follows f join public_post_likes l on l.account_id=f.recipient_id where f.requester_id=v.id and l.post_id=p.id and l.account_id<>p.account_id)) as followed_endorsed,
      (v.id is not null and exists(
        select 1 from public_post_likes l where l.post_id=p.id and l.account_id=v.id
      )) as liked_by_viewer,
      (select count(*)::int from public_posts rp join user_accounts rpa on rpa.id=rp.account_id join public_profiles rpp on rpp.account_id=rpa.id where rp.quoted_post_id=p.id and rp.publication_state='published' and rp.audience='everyone' and not rpp.private_account and rpa.status in ('active','warned') and rpa.beta_access='approved' and rpa.email_verified_at is not null) as repost_count,
      (select rp.id from public_posts rp where rp.quoted_post_id=p.id and rp.account_id=v.id and rp.publication_state='published' limit 1) as viewer_repost_id,
      coalesce(reply_data.replies,'[]'::jsonb) as replies
    from public_posts p
    join user_accounts a on a.id=p.account_id
    join public_profiles profile on profile.account_id=a.id
    cross join viewer v
    left join public_posts qp on qp.id=p.quoted_post_id and qp.publication_state='published'
    left join user_accounts qa on qa.id=qp.account_id
    left join public_replies qr on qr.id=p.quoted_reply_id and qr.publication_state='published'
    left join user_accounts qra on qra.id=qr.account_id
    left join public_profiles qrf on qrf.account_id=qra.id
    left join public_posts qrp on qrp.id=qr.post_id
    left join user_accounts qrpa on qrpa.id=qrp.account_id
    left join public_profiles qrpf on qrpf.account_id=qrpa.id
    left join lateral (
      select jsonb_agg(jsonb_build_object('id',m.id,'name',pm.display_name,'alt',pm.alt_text,'kind',case when m.content_type like 'video/%' then 'video' else 'image' end,'position',pm.position,
        'state',case when m.state in ('uploaded','processing') and (process_job.state='dead' or process_job.state='running' and (process_job.locked_at is null or process_job.locked_at<now()-interval '10 minutes')) then 'failed' else m.state end,
        'processingJobState',case when process_job.state='running' and (process_job.locked_at is null or process_job.locked_at<now()-interval '10 minutes') then 'dead' else process_job.state end,
        'processingError',case when process_job.state='running' and (process_job.locked_at is null or process_job.locked_at<now()-interval '10 minutes') then coalesce(process_job.last_error_code,'worker_timeout') else process_job.last_error_code end,
        'posterUrl',case when m.poster_key is not null and m.state='published' then '/api/media/'||m.id::text||'/thumbnail' else null end,'hls',m.state='published' and m.approved_key like '%/master.m3u8') order by pm.position) attachments
      from public_post_media pm join media_assets m on m.id=pm.media_id
      left join lateral (select j.state,j.last_error_code,j.locked_at from job_outbox j where j.job_type='process_upload' and j.aggregate_id=m.id and coalesce(j.payload->>'generatePoster','false')<>'true' and coalesce(j.payload->>'stripPublishedImageMetadata','false')<>'true' order by j.created_at desc limit 1) process_job on true
      where pm.post_id=p.id and (m.state='published' or p.account_id=v.id and p.publication_state='held')
    ) media_data on true
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id',r.id,
        'shortId',r.short_id,
        'post',r.post_id,
        'author',r.account_id,
        'username',ra.username,
        'name',ra.display_name,'verified',ra.profile_verified_at is not null,
        'avatar_id',(select avatar_id from public_profile_photos where account_id=ra.id),
        'text',r.body,
        'parent',r.parent_id,
        'created',r.created_at,
        'edited',(r.edited_at is not null),
        'likeCount',(select count(*)::int from public_reply_likes rl where rl.reply_id=r.id),
        'repostCount',(select count(*)::int from public_posts rp join user_accounts rpa on rpa.id=rp.account_id join public_profiles rpp on rpp.account_id=rpa.id where rp.quoted_reply_id=r.id and rp.publication_state='published' and rp.audience='everyone' and not rpp.private_account and rpa.status in ('active','warned') and rpa.beta_access='approved' and rpa.email_verified_at is not null),
        'viewerRepostId',(select rp.id from public_posts rp where rp.quoted_reply_id=r.id and rp.account_id=v.id and rp.publication_state='published' order by rp.created_at desc,rp.id desc limit 1),
        'likedByViewer',(v.id is not null and exists(
          select 1 from public_reply_likes rl where rl.reply_id=r.id and rl.account_id=v.id
        ))
      ) order by r.created_at) as replies,
      string_agg(r.body,E'\n') filter (where r.parent_id is null) as search_text
      from public_replies r
      join user_accounts ra on ra.id=r.account_id
      where r.post_id=p.id
        and r.publication_state='published'
        and ra.status in ('active','warned') and ra.beta_access='approved' and ra.email_verified_at is not null
        and not exists(
          select 1 from public_blocks b
          where v.id is not null
            and ((b.blocker_id=v.id and b.blocked_id=r.account_id)
              or (b.blocker_id=r.account_id and b.blocked_id=v.id))
        )
    ) reply_data on true
    cross join lateral (
      select case when ${tsquery}::text is null then 0::numeric else
        round(ts_rank_cd(to_tsvector('simple',p.body||E'\n'||coalesce(qr.body,'')||E'\n'||coalesce(reply_data.search_text,'')),to_tsquery('simple',${tsquery}))::numeric,6)
      end as search_rank
    ) search_score
    where (p.publication_state='published' or (p.publication_state='held' and p.account_id=v.id and ${!!authorId||!!postId}::boolean
      and exists(select 1 from public_post_media own_pm where own_pm.post_id=p.id)
      and not exists(select 1 from public_post_media own_pm join moderation_cases own_case on own_case.media_id=own_pm.media_id left join restricted_case_metadata own_restricted on own_restricted.case_id=own_case.id where own_pm.post_id=p.id and own_case.restricted and (own_case.status<>'resolved' or not (own_restricted.reporting_status in ('submitted','not_reportable') and own_restricted.reporting_decided_at is not null and own_restricted.preservation_state in ('preserved','not_required') and (own_restricted.reporting_status<>'submitted' or (own_restricted.retention_until is not null and coalesce(jsonb_array_length(own_restricted.preservation_manifest),0)>0)))))))
      and (not (p.search_only or coalesce(qp.search_only,false) or coalesce(qrp.search_only,false)) or ${!!tsquery||!!postId||options.saved||options.liked}::boolean or (p.account_id=v.id and ${!!authorId}::boolean))
      and ${!options.query||!!tsquery}::boolean
      and (${postId}::text is null or p.id::text=${postId}::text or p.short_id=${postId}::text)
      and (${authorId}::uuid is null or (p.account_id=${authorId}::uuid and (p.account_id=v.id or p.audience='everyone')))
      and (${audience}::text is null or (p.audience=${audience}::text and p.quoted_post_id is null and p.quoted_reply_id is null))
      and (${!options.saved}::boolean or (v.id is not null and exists(
        select 1 from public_account_state saved_state where saved_state.account_id=v.id and (
          (saved_state.state->'saves') ? p.id::text
          or exists(select 1 from jsonb_array_elements(coalesce(reply_data.replies,'[]'::jsonb)) saved_reply where (saved_state.state->'saves') ? (saved_reply->>'id'))
        )
      )))
      and (${!options.liked}::boolean or (v.id is not null and (
        exists(select 1 from public_post_likes liked_post where liked_post.post_id=p.id and liked_post.account_id=v.id)
        or exists(select 1 from jsonb_array_elements(coalesce(reply_data.replies,'[]'::jsonb)) liked_reply where liked_reply->'likedByViewer'='true'::jsonb)
      )))
      and (${!following}::boolean or (v.id is not null and exists(select 1 from public_follows f where f.requester_id=v.id and f.recipient_id=p.account_id)))
      and (${tsquery}::text is null or to_tsvector('simple',p.body)@@to_tsquery('simple',${tsquery}) or to_tsvector('simple',coalesce(qr.body,''))@@to_tsquery('simple',${tsquery}) or exists(
        select 1 from public_replies sr join user_accounts sra on sra.id=sr.account_id
        where sr.post_id=p.id and sr.parent_id is null and sr.publication_state='published' and sra.status in ('active','warned') and sra.beta_access='approved' and sra.email_verified_at is not null
          and to_tsvector('simple',sr.body)@@to_tsquery('simple',${tsquery})
          and not exists(select 1 from public_blocks sb where v.id is not null and ((sb.blocker_id=v.id and sb.blocked_id=sr.account_id) or (sb.blocker_id=sr.account_id and sb.blocked_id=v.id)))
      ))
      and (${tsquery}::text is null or search_score.search_rank>0)
      and (${!cursor}::boolean or (search_score.search_rank,(case when ${following}::boolean then p.created_at else coalesce(p.published_at,p.created_at) end),p.id)<(${cursor?.rank??null}::numeric,${cursor?.at??null}::timestamptz,${cursor?.id??null}::uuid))
      and a.status in ('active','warned') and a.beta_access='approved'
      and a.email_verified_at is not null
      and (
        (not profile.private_account and p.audience='everyone')
        or (v.id is not null and (
          p.account_id=v.id
          or (p.audience<>'private' and exists(select 1 from public_follows f where f.requester_id=v.id and f.recipient_id=p.account_id
            and (p.audience<>'followers' or exists(select 1 from public_follows mutual where mutual.requester_id=p.account_id and mutual.recipient_id=v.id))))
        ))
      )
      and not exists(
        select 1 from public_blocks b
        where v.id is not null
          and ((b.blocker_id=v.id and b.blocked_id=p.account_id)
            or (b.blocker_id=p.account_id and b.blocked_id=v.id))
      )
      and (p.quoted_post_id is null or exists(select 1 from public_posts original join user_accounts oa on oa.id=original.account_id join public_profiles op on op.account_id=oa.id where original.id=p.quoted_post_id and original.publication_state='published' and oa.status in ('active','warned') and oa.beta_access='approved' and oa.email_verified_at is not null and ((not op.private_account and original.audience='everyone') or (v.id is not null and (original.account_id=v.id or (original.audience<>'private' and exists(select 1 from public_follows f where f.requester_id=v.id and f.recipient_id=original.account_id and (original.audience<>'followers' or exists(select 1 from public_follows mutual where mutual.requester_id=original.account_id and mutual.recipient_id=v.id))))))) and not exists(select 1 from public_blocks b where v.id is not null and ((b.blocker_id=v.id and b.blocked_id=original.account_id) or (b.blocker_id=original.account_id and b.blocked_id=v.id)))))
      and (p.quoted_reply_id is null or (
        qr.id is not null and qrp.publication_state='published' and qrp.audience='everyone'
        and not qrf.private_account and not qrpf.private_account
        and qra.status in ('active','warned') and qra.beta_access='approved' and qra.email_verified_at is not null
        and qrpa.status in ('active','warned') and qrpa.beta_access='approved' and qrpa.email_verified_at is not null
        and not exists(select 1 from public_blocks b where v.id is not null and (
          (b.blocker_id=v.id and b.blocked_id in (qr.account_id,qrp.account_id))
          or (b.blocked_id=v.id and b.blocker_id in (qr.account_id,qrp.account_id))
        ))
      ))
    order by search_score.search_rank desc,(case when ${following}::boolean then p.created_at else coalesce(p.published_at,p.created_at) end) desc,p.id desc
    limit ${limit+1}`;
  return json(discoveryPage(rows,options));
}

export async function createPublicPost(request,dependencies={}){
  const account=await (dependencies.session||publicSession)(request);await (dependencies.rateLimit||rateLimit)(request,account.id,30);
  const sql=dependencies.sql||database(),sendNotification=async(...args)=>{try{await (dependencies.notify||notify)(...args);}catch{console.error('Activity notification delivery failed.');}},moderate=dependencies.moderate||moderateTextAndImages;let data;try{data=await request.json();}catch{throw Object.assign(new Error('Expected a JSON post'),{status:400,code:'invalid_json'});}
  if(!data||typeof data!=='object'||Array.isArray(data))throw Object.assign(new Error('Expected a JSON post'),{status:400,code:'invalid_json'});
  if(hasPausedAttachments(data))return json({error:'Media uploads are paused. You can still publish text posts.',code:'media_uploads_paused'},503);
  const id=String(data.id||randomUUID()),text=String(data.text||'').trim(),quoteId=data.quotedPost?String(data.quotedPost):null,replyQuoteId=data.quotedReply?String(data.quotedReply):null,isRepost=!!(quoteId||replyQuoteId);
  const audience=data.audience===undefined?(account.post_audience||'everyone'):data.audience;
  if(!['everyone','followers','private'].includes(audience))throw Object.assign(new Error('Select a valid post audience.'),{status:400,code:'invalid_audience'});
  if(!uuid.test(id)||(!text&&!isRepost&&!data.attachments?.length)||text.length>MAX_POST_CHARS||quoteId&&!uuid.test(quoteId)||replyQuoteId&&!uuid.test(replyQuoteId)||(quoteId&&replyQuoteId))throw Object.assign(new Error(`A post needs a valid ID and up to ${MAX_POST_CHARS.toLocaleString('en-US')} characters of text.`),{status:400,code:'invalid_post'});
  const attachments=Array.isArray(data.attachments)?data.attachments:[];
  const mediaLimitError=postMediaLimitError(attachments);
  if(mediaLimitError||attachments.some(item=>!item||!uuid.test(String(item.id||''))||!['image','video'].includes(item.kind)||typeof item.name!=='string'||item.name.length>255||(item.alt!==undefined&&item.alt!==null&&(typeof item.alt!=='string'||item.alt.length>1000))))throw Object.assign(new Error(mediaLimitError||'Post media attachments are invalid.'),{status:400,code:'invalid_attachments'});
  const contentBlocks=Array.isArray(data.contentBlocks)?data.contentBlocks:(text?[{type:'text',text},...attachments.map((_,position)=>({type:'media',position}))]:attachments.map((_,position)=>({type:'media',position})));
  const mediaPositions=contentBlocks.filter(block=>block?.type==='media').map(block=>block.position),blockTextLength=contentBlocks.filter(block=>block?.type==='text').reduce((sum,block)=>sum+(typeof block.text==='string'?block.text.length:Infinity),0);
  if(contentBlocks.length>100||contentBlocks.some(block=>!block||!['text','media'].includes(block.type)||(block.type==='text'&&(typeof block.text!=='string'||block.text.length>MAX_POST_CHARS))||(block.type==='media'&&(!Number.isSafeInteger(block.position)||block.position<0||block.position>=attachments.length)))||blockTextLength>MAX_POST_CHARS||contentBlocks.filter(block=>block.type==='text').map(block=>block.text).join('\n').trim()!==text||mediaPositions.length!==attachments.length||new Set(mediaPositions).size!==attachments.length||mediaPositions.some(position=>!attachments.some(item=>item.position===position)))throw Object.assign(new Error('Ordered post content is invalid.'),{status:400,code:'invalid_content_blocks'});
  const existing=()=>postReceipt(sql,account.id,{id,text,audience,ai:isRepost&&!text&&!attachments.length?false:data.ai===true,quoteId,replyQuoteId,contentBlocks,attachments});
  const receipt=await existing();if(receipt)return json(receipt,receipt.post.status==='published'?200:202);
  if(attachments.length){
    const ids=attachments.map(item=>item.id);
    if(new Set(ids).size!==ids.length)throw Object.assign(new Error('The same media cannot be attached twice.'),{status:400,code:'invalid_attachments'});
    const owned=await sql`
      select m.id,m.content_type,m.state from media_assets m where m.id=any(${ids}::uuid[]) and m.account_id=${account.id} and m.purpose='post'
        and m.state in ('requested','uploaded','processing','failed','held','published')
        and (m.state<>'published' or m.approved_key is not null)
        and not exists(select 1 from public_post_media pm where pm.media_id=m.id)
    `;
    if(owned.length!==attachments.length||owned.some(item=>attachments.find(x=>x.id===item.id)?.kind!==(item.content_type.startsWith('video/')?'video':'image')))
      throw Object.assign(new Error('Every attachment must be a unique, owned upload that is not already attached to another post.'),{status:409,code:'media_not_attachable'});
  }
  const requestId=randomUUID();
  let source=[];
  if(replyQuoteId){
    source=await sql`select r.id,r.account_id,r.post_id as target_id from public_replies r join user_accounts a on a.id=r.account_id join public_profiles rf on rf.account_id=a.id join public_posts p on p.id=r.post_id join user_accounts pa on pa.id=p.account_id join public_profiles profile on profile.account_id=pa.id where r.id=${replyQuoteId} and r.publication_state='published' and p.publication_state='published' and p.audience='everyone' and not p.search_only and not profile.private_account and not rf.private_account and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null and pa.status in ('active','warned') and pa.beta_access='approved' and pa.email_verified_at is not null and not exists(select 1 from public_blocks b where (b.blocker_id=${account.id} and b.blocked_id in (r.account_id,p.account_id)) or (b.blocked_id=${account.id} and b.blocker_id in (r.account_id,p.account_id))) limit 1`;
  }else if(quoteId){
    source=await sql`select p.id,p.account_id,p.id as target_id from public_posts p join user_accounts a on a.id=p.account_id join public_profiles profile on profile.account_id=a.id where p.id=${quoteId} and p.publication_state='published' and (p.body<>'' or exists(select 1 from public_post_media pm1 where pm1.post_id=p.id) or (p.quoted_post_id is null and p.quoted_reply_id is null)) and p.audience='everyone' and not p.search_only and not profile.private_account and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null and not exists(select 1 from public_blocks b where (b.blocker_id=${account.id} and b.blocked_id=p.account_id) or (b.blocker_id=p.account_id and b.blocked_id=${account.id})) limit 1`;
  }
  if(isRepost&&!source.length)throw Object.assign(new Error('This contribution is unavailable for reposting.'),{status:404,code:'post_not_found'});
  const sendRepostNotification=async()=>{
    const recipient=source[0].account_id;
    if(audience==='followers'&&!(await sql`select 1 from public_follows f
      join public_follows mutual on mutual.requester_id=f.recipient_id and mutual.recipient_id=f.requester_id
      where f.requester_id=${account.id} and f.recipient_id=${recipient}`).length)return;
    await sendNotification(sql,recipient,account.id,source[0].target_id,'repost',`${account.display_name} reposted your ${replyQuoteId?'reply':'post'}.`,'notifyReposts');
  };
  if(isRepost&&!text&&!attachments.length){
    const inserted=await insertWithPublicIdRetry(shortId=>sql`with post as (insert into public_posts(id,short_id,account_id,body,audience,ai_assisted,quoted_post_id,quoted_reply_id,publication_state,published_at) values (${id},${shortId},${account.id},'',${audience},false,${quoteId},${replyQuoteId},'published',now()) on conflict(id) do nothing returning id,short_id,quoted_post_id,quoted_reply_id),logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_reposted','public_post',post.id::text,${requestId},'Repost of a published public contribution',jsonb_build_object('quotedPostId',post.quoted_post_id,'quotedReplyId',post.quoted_reply_id) from post returning id) select post.id,post.short_id from post join logged on true`,'public_posts_short_id_key',dependencies.generatePublicId||generatePublicId);
    if(!inserted.length){const receipt=await existing();if(receipt)return json(receipt,receipt.post.status==='published'?200:202);}
    if(audience!=='private')await sendRepostNotification();
    return json({post:{id,shortId:inserted[0]?.short_id,status:'published',quotedPost:quoteId,quotedReply:replyQuoteId},message:'Repost published.'},201);
  }
  const rows=await insertWithPublicIdRetry(shortId=>sql`with post as (insert into public_posts(id,short_id,account_id,body,content_blocks,audience,ai_assisted,quoted_post_id,quoted_reply_id) values (${id},${shortId},${account.id},${text},${JSON.stringify(contentBlocks)}::jsonb,${audience},${data.ai===true},${quoteId},${replyQuoteId}) on conflict(id) do nothing returning id,short_id,account_id,body,quoted_post_id,quoted_reply_id), media_links as (insert into public_post_media(post_id,media_id,position,display_name,alt_text) select post.id,x.id,x.position,x.name,nullif(left(btrim(x.alt),1000),'') from post cross join jsonb_to_recordset(${JSON.stringify(attachments)}::jsonb) as x(id uuid,name text,kind text,position integer,alt text) returning post_id), target as (insert into moderation_text_targets(target_kind,target_id,body) select 'post',id,body from post returning target_id), moderation as (insert into moderation_cases(target_kind,target_id,account_id,source,reason_code,priority,status,publication_state) select 'post',id,account_id,'prepublication','automated_text_check','normal','pending','held' from post returning id,target_id), detector as (insert into detector_runs(case_id,provider,model_version,state,required,result_code,safe_summary) select id,'openai',${process.env.OPENAI_MODERATION_MODEL||'omni-moderation-latest'},'pending',true,'queued','Text safety check pending' from moderation returning id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_submitted','public_post',post.id::text,${requestId},'Awaiting required moderation',jsonb_build_object('accountId',post.account_id,'audience',${audience}::text,'quotedPostId',post.quoted_post_id,'quotedReplyId',post.quoted_reply_id,'mediaCount',${attachments.length}::integer) from post join target on target.target_id=post.id returning id) select post.id,post.short_id,moderation.id case_id from post join moderation on moderation.target_id=post.id join detector on true join logged on true limit 1`,'public_posts_short_id_key',dependencies.generatePublicId||generatePublicId);
  if(!rows.length){const receipt=await existing();if(receipt)return json(receipt,receipt.post.status==='published'?200:202);}
  if(publishPostContentBeforeReview()){
    let result,error;
    try{result=text?await moderate(text):{provider:'openai',model:'not_applicable',flagged:false,scores:{}};}catch(reason){error=reason;}
    const published=await publishPostForReview(sql,{id,caseId:rows[0].case_id,result,error});
    if(published&&audience!=='private')try{
      if(isRepost)await sendRepostNotification();
      else{const recipients=await sql`select f.recipient_id from public_follows f where f.requester_id=${account.id} and coalesce((select state->'settings'->>'notifyFollowedPosts' from public_account_state where account_id=f.recipient_id),'true')<>'false'`;for(const recipient of recipients)await sendNotification(sql,recipient.recipient_id,account.id,id,'post',`${account.display_name} published a post.`,'notifyFollowedPosts');const mentioned=await sql`select a.id from user_accounts a where a.id<>${account.id} and lower(${text}) like '%@'||lower(a.username)||'%'`;for(const recipient of mentioned)await sendNotification(sql,recipient.id,account.id,id,'mention',`${account.display_name} mentioned you in a post.`,'notifyMentions');}
    }catch(error){console.error('Post publication notification failed:',error?.code||'notification_failed');}
    return json({post:{id,shortId:rows[0].short_id,status:published?'published':'held',caseId:rows[0].case_id},message:published?'Post published.':'Post is held for reviewer assessment.'},published?201:202);
  }
  try{
    const result=text?await moderate(text):{provider:'openai',model:'not_applicable',flagged:false,scores:{}};
    const state=result.flagged?'flagged':'passed';
    const updated=await sql`
      with checked as (
        update detector_runs set state=${state},model_version=${result.model},
          category_scores=${JSON.stringify({scores:result.scores,categories:result.categories})}::jsonb,
          result_code=${text?(result.flagged?'flagged':'clear'):'no_text'},
          safe_summary=${text?(result.flagged?'Flagged for trained reviewer decision':'Post text checked by OpenAI Moderation'):'No text to check; media has its own review'},completed_at=now()
        where case_id=${rows[0].case_id} and provider='openai' and state='pending' returning case_id
      ), published as (
        update public_posts p set publication_state='published',published_at=now()
        from checked c join moderation_cases mc on mc.id=c.case_id
        where p.id=mc.target_id and p.publication_state='held' and ${!result.flagged}
          and not exists(select 1 from moderation_cases rc where rc.target_kind='post' and rc.target_id=p.id and rc.restricted and rc.status<>'resolved')
          and not exists(
            select 1 from public_post_media pm join media_assets ma on ma.id=pm.media_id
            where pm.post_id=p.id and (ma.state<>'published' or ma.approved_key is null or exists(
              select 1 from moderation_cases rc where rc.media_id=ma.id
                and (rc.restricted and rc.status<>'resolved' or rc.source='upload'
                  and (rc.status='escalated' or (ma.content_type not like 'video/%' and not ${publishPostMediaBeforeReview()} and rc.status<>'resolved')))
            ))
          )
        returning p.id
      ), resolved as (
        update moderation_cases c set status=case when ${!result.flagged} then 'resolved' else c.status end,
          outcome=case when ${!result.flagged} then 'approved' else null end,
          publication_state=case when exists(select 1 from published) then 'published' else 'held' end,
          reason='Required text check completed',resolved_at=case when ${!result.flagged} then now() else null end,updated_at=now()
        from checked x where c.id=x.case_id and c.status<>'resolved' returning c.id
      ), logged as (
        insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value)
        select case when exists(select 1 from published) then 'post_published' else 'post_held_for_review' end,
          'public_post',${id},${randomUUID()},
          case when ${result.flagged} then 'OpenAI flagged the text for review'
               when exists(select 1 from published) then 'Required prepublication checks passed'
               else 'Attachments still require review' end,
          jsonb_build_object('provider',${result.provider}::text,'model',${result.model}::text,'flagged',${result.flagged}::boolean,'mediaCount',${attachments.length}::integer)
        returning id
      )
      select (select id from published limit 1) published_id,(select case_id from checked limit 1) case_id
    `;
    const published=!!updated[0]?.published_id;
    try{
      if(published&&audience!=='private'&&isRepost)await sendRepostNotification();
      else if(published&&audience!=='private'){const recipients=await sql`select f.recipient_id from public_follows f where f.requester_id=${account.id} and coalesce((select state->'settings'->>'notifyFollowedPosts' from public_account_state where account_id=f.recipient_id),'true')<>'false'`;for(const recipient of recipients)await sendNotification(sql,recipient.recipient_id,account.id,id,'post',`${account.display_name} published a post.`,'notifyFollowedPosts');const mentioned=await sql`select a.id from user_accounts a where a.id<>${account.id} and lower(${text}) like '%@'||lower(a.username)||'%' and coalesce((select state->'settings'->>'notifyMentions' from public_account_state where account_id=a.id),'true')<>'false'`;for(const recipient of mentioned)await sendNotification(sql,recipient.id,account.id,id,'mention',`${account.display_name} mentioned you in a post.`,'notifyMentions');}
    }catch(error){console.error('Post publication notification failed:',error?.code||'notification_failed');}
    return json({post:{id,shortId:rows[0].short_id,status:published?'published':'held',caseId:updated[0]?.case_id},message:published?'Post published.':'Post is held for reviewer assessment.'},published?201:202);
  }catch(error){
    const code=String(error?.code||'detector_failed').replace(/[^a-z0-9_-]/gi,'_').slice(0,80);
    await sql`with failed as (update detector_runs set state='failed',result_code=${code},safe_summary='Required automated text check unavailable; post remains unpublished',completed_at=now() where case_id=${rows[0].case_id} and provider='openai' and state='pending' returning case_id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) values ('post_moderation_failed','public_post',${id},${randomUUID()},${code},jsonb_build_object('publicationState','held')) returning id) select 1`;
    return json({post:{id,shortId:rows[0].short_id,status:'held',caseId:rows[0].case_id},message:'Post is held because the required moderation check is unavailable.'},202);
  }
}

function editedPostContent(data,post,attached){
  if(data.text===undefined&&data.contentBlocks===undefined)return null;
  const invalid=()=>Object.assign(new Error('Ordered post content is invalid.'),{status:400,code:'invalid_content_blocks'});
  const byPosition=new Map(attached.map(item=>[item.position,item.id]));
  const attachedIds=new Set(attached.map(item=>item.id));
  const text=data.text===undefined?post.body:data.text;
  if(typeof text!=='string'||text.trim().length>MAX_POST_CHARS)throw invalid();
  const previousMedia=attached.map(item=>({type:'media',mediaId:item.id}));
  const previous=post.content_blocks?.length
    ?post.content_blocks.flatMap(block=>block.type==='text'?block.text.trim()?[{type:'text',text:block.text.trim()}]:[]
      :byPosition.has(block.position)?[{type:'media',mediaId:byPosition.get(block.position)}]:[])
    :[...(post.body?[{type:'text',text:post.body}]:[]),...previousMedia];
  if(data.contentBlocks===undefined&&text.trim()===post.body)return null;

  const input=data.contentBlocks===undefined?[{type:'text',text},...previousMedia]:data.contentBlocks;
  if(!Array.isArray(input)||input.length>100)throw invalid();
  const media=new Set(),blocks=[];
  for(const block of input){
    if(block?.type==='text'&&typeof block.text==='string'&&block.text.length<=MAX_POST_CHARS){
      const value=block.text.trim();
      if(value)blocks.push({type:'text',text:value});
      continue;
    }
    if(block?.type!=='media')throw invalid();
    const mediaId=block.mediaId===undefined?byPosition.get(block.position):block.mediaId;
    if(!attachedIds.has(mediaId)||media.has(mediaId))throw invalid();
    media.add(mediaId);
    blocks.push({type:'media',mediaId});
  }
  const body=blocks.filter(block=>block.type==='text').map(block=>block.text).join('\n');
  if(body!==text.trim()||(!body&&!media.size&&!post.quoted_post_id&&!post.quoted_reply_id))throw invalid();
  if(body===post.body&&JSON.stringify(blocks)===JSON.stringify(previous))return null;

  const retained=[];
  const contentBlocks=blocks.map(block=>{
    if(block.type==='text')return block;
    const position=retained.length;
    retained.push({id:block.mediaId,position});
    return {type:'media',position};
  });
  return {text:body,contentBlocks,retained};
}

export async function updatePublicPost(request,id,dependencies={}){
  const account=await (dependencies.session||publicSession)(request);
  await (dependencies.rateLimit||rateLimit)(request,account.id,30);
  const notFound=()=>Object.assign(new Error('Post not found or no longer editable'),{status:404,code:'post_not_found'});
  if(!uuid.test(id))throw Object.assign(new Error('Post ID is invalid'),{status:400,code:'invalid_post'});
  const data=await request.json().catch(()=>null);
  if(!data||typeof data!=='object'||Array.isArray(data))throw Object.assign(new Error('Expected a JSON post'),{status:400,code:'invalid_json'});
  const audience=data.audience;
  if(audience!==undefined&&!['everyone','followers','private'].includes(audience))
    throw Object.assign(new Error('Select a valid post audience.'),{status:400,code:'invalid_audience'});
  const sql=dependencies.sql||database(),requestId=randomUUID();
  const [post]=await sql`
    select p.body,p.content_blocks,p.audience,p.quoted_post_id,p.quoted_reply_id,p.edited_at::text edited_at,
      coalesce((select jsonb_agg(jsonb_build_object('id',pm.media_id,'position',pm.position) order by pm.position)
        from public_post_media pm where pm.post_id=p.id),'[]'::jsonb) attached
    from public_posts p where p.id=${id} and p.account_id=${account.id} and p.publication_state='published'`;
  if(!post)throw notFound();

  const edit=editedPostContent(data,post,post.attached);
  if(!edit){
    if(audience!==undefined&&audience!==post.audience){
      const rows=await sql`with changed as (
        update public_posts set audience=${audience} where id=${id} and account_id=${account.id} and publication_state='published'
        returning id
      ), logged as (
        insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value)
        select ${account.id}::text,'post_audience_changed','public_post',id::text,${requestId},'Post audience changed by its author',
          jsonb_build_object('audience',${audience}::text) from changed returning id
      ) select id from logged`;
      if(!rows.length)throw notFound();
    }
    return json({post:{id,status:'published'},message:'Post updated.'});
  }

  const {text,contentBlocks,retained}=edit;
  const rows=await sql`
    with updated as (
      update public_posts set body=${text},content_blocks=${JSON.stringify(contentBlocks)}::jsonb,
        audience=coalesce(${audience??null}::text,audience),publication_state='held',published_at=null,edited_at=now()
      where id=${id} and account_id=${account.id} and publication_state='published'
        and edited_at is not distinct from ${post.edited_at}::timestamptz
      returning id,account_id,body,audience
    ), archived as (
      insert into public_post_versions(post_id,editor_account_id,body)
      select updated.id,${account.id},${post.body} from updated where ${text!==post.body}
      returning post_id
    ), retained as (
      select * from jsonb_to_recordset(${JSON.stringify(retained)}::jsonb) as media(id uuid,position integer)
    ), reordered as (
      update public_post_media pm set position=retained.position from updated,retained
      where pm.post_id=updated.id and pm.media_id=retained.id and pm.position<>retained.position
      returning pm.media_id
    ), detached as (
      delete from public_post_media pm using updated
      where pm.post_id=updated.id and not exists(select 1 from retained where retained.id=pm.media_id)
      returning pm.media_id
    ), target as (
      insert into moderation_text_targets(target_kind,target_id,body)
      select 'post',id,body from updated where true
      on conflict (target_kind,target_id) do update set body=excluded.body returning target_id
    ), moderation as (
      insert into moderation_cases(target_kind,target_id,account_id,source,reason_code,priority,status,publication_state)
      select 'post',id,account_id,'prepublication','author_edit_check','normal','pending','held' from updated returning id,target_id
    ), detector as (
      insert into detector_runs(case_id,provider,model_version,state,required,result_code,safe_summary)
      select id,'openai',${process.env.OPENAI_MODERATION_MODEL||'omni-moderation-latest'},'pending',true,'queued',
        'Edited post safety check pending' from moderation returning id
    ), logged as (
      insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value)
      select ${account.id}::text,'post_edit_submitted','public_post',updated.id::text,${requestId},'Awaiting required moderation',
        jsonb_build_object('audience',updated.audience,'removedMediaCount',(select count(*) from detached))
      from updated join target on target.target_id=updated.id join moderation on moderation.target_id=updated.id join detector on true
      returning id
    ) select updated.id,updated.audience,moderation.id case_id from updated join moderation on moderation.target_id=updated.id join logged on true`;
  if(!rows.length)throw Object.assign(new Error('This post changed while you were editing it. Reopen it and try again.'),{status:409,code:'edit_conflict'});
  const moderate=dependencies.moderate||moderateTextAndImages;
  const checkText=()=>text?moderate(text):{provider:'openai',model:'not_applicable',flagged:false,scores:{}};
  if(publishPostContentBeforeReview()){
    let result,error;
    try{result=await checkText();}catch(reason){error=reason;}
    const published=await publishPostForReview(sql,{id,caseId:rows[0].case_id,result,error});
    return json({post:{id,status:published?'published':'held'},message:published?'Post updated.':'Your edit is saved for review.'},published?200:202);
  }
  try{
    const result=await checkText(),state=result.flagged?'flagged':'passed';
    const checked=await sql`with done as (update detector_runs set state=${state},model_version=${result.model},category_scores=${JSON.stringify(result.scores)},result_code=${result.flagged?'flagged':'clear'},safe_summary=${result.flagged?'Edited text flagged for trained reviewer decision':'No categories flagged by OpenAI Moderation'},completed_at=now() where case_id=${rows[0].case_id} and provider='openai' and state='pending' returning case_id), published as (update public_posts p set publication_state='published',published_at=now() from done d join moderation_cases c on c.id=d.case_id where p.id=c.target_id and ${!result.flagged} returning p.id), resolved as (update moderation_cases c set status='resolved',outcome='approved',publication_state='published',reason='Required edited-text check completed',resolved_at=now(),updated_at=now() from done d where c.id=d.case_id and ${!result.flagged} returning c.id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) select ${result.flagged?'post_edit_held_for_review':'post_edited_and_published'},'public_post',${id},${requestId},${result.flagged?'OpenAI flagged the edited text for review':'Required OpenAI check passed'},jsonb_build_object('provider',${result.provider}::text,'model',${result.model}::text,'flagged',${result.flagged}::boolean) returning id) select (select id from published limit 1) published_id`;
    const published=!!checked[0]?.published_id;
    if(published&&rows[0].audience!=='private'){const recipients=await sql`select f.recipient_id from public_follows f where f.requester_id=${account.id} and coalesce((select state->'settings'->>'notifyFollowedPosts' from public_account_state where account_id=f.recipient_id),'true')<>'false'`;for(const recipient of recipients)await notify(sql,recipient.recipient_id,account.id,id,'post',`${account.display_name} edited a post.`,'notifyFollowedPosts');}
    return json({post:{id,status:published?'published':'held'},message:published?'Post updated and published after its text check.':'Your edit is saved but held for reviewer assessment.'},published?200:202);
  }catch(error){
    const code=String(error?.code||'detector_failed').replace(/[^a-z0-9_-]/gi,'_').slice(0,80);
    await sql`with failed as (update detector_runs set state='failed',result_code=${code},safe_summary='Required edit safety check unavailable; post remains unpublished',completed_at=now() where case_id=${rows[0].case_id} and provider='openai' and state='pending' returning case_id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) values ('post_edit_moderation_failed','public_post',${id},${requestId},${code},jsonb_build_object('publicationState','held')) returning id) select 1`;
    return json({post:{id,status:'held'},message:'Your edit is saved but held because its required moderation check is unavailable.'},202);
  }
}

export async function deletePublicPost(request,id,dependencies={}){
  const account=await (dependencies.session||publicSession)(request);await (dependencies.rateLimit||rateLimit)(request,account.id,30);if(!uuid.test(id))throw Object.assign(new Error('Post ID is invalid'),{status:400,code:'invalid_post'});
  const sql=dependencies.sql||database();
  const assets=await sql`select m.id,m.content_type,m.quarantine_key,m.derivative_key,m.approved_key,m.poster_key,
    exists(select 1 from moderation_cases c left join restricted_case_metadata r on r.case_id=c.id where c.media_id=m.id and c.restricted and (c.status<>'resolved' or not (r.reporting_status in ('submitted','not_reportable') and r.reporting_decided_at is not null and r.preservation_state in ('preserved','not_required') and (r.reporting_status<>'submitted' or (r.retention_until is not null and coalesce(jsonb_array_length(r.preservation_manifest),0)>0))))) protected
    from public_posts p join public_post_media pm on pm.post_id=p.id join media_assets m on m.id=pm.media_id where p.id=${id} and p.account_id=${account.id}`;
  const rows=await sql`with attachments as materialized (select pm.media_id from public_post_media pm where pm.post_id=${id}),
    deleted as (delete from public_posts where id=${id} and account_id=${account.id} returning id),
    media_cases as (update moderation_cases c set status='resolved',outcome='rejected',publication_state='removed',reason='Post deleted by its author',resolved_at=now(),updated_at=now(),version=version+1 from attachments a,deleted d where c.target_kind<>'post' and c.media_id=a.media_id and not c.restricted and c.status<>'resolved' returning c.id),
    retired as (update media_assets m set state='rejected',updated_at=now() from attachments a,deleted d where m.id=a.media_id and not exists(select 1 from moderation_cases c left join restricted_case_metadata r on r.case_id=c.id where c.media_id=m.id and c.restricted and (c.status<>'resolved' or not (r.reporting_status in ('submitted','not_reportable') and r.reporting_decided_at is not null and r.preservation_state in ('preserved','not_required') and (r.reporting_status<>'submitted' or (r.retention_until is not null and coalesce(jsonb_array_length(r.preservation_manifest),0)>0))))) returning m.id),
    canceled_jobs as (update job_outbox j set state='done',locked_at=null,last_error_code='author_deleted',updated_at=now() from retired r where j.aggregate_id=r.id and j.job_type='process_upload' and j.state in ('queued','running','retry') returning j.id),
    cleared_text as (delete from moderation_text_targets t using deleted d where t.target_kind='post' and t.target_id=d.id returning t.target_id),
    resolved as (update moderation_cases c set status='resolved',outcome='rejected',publication_state='removed',reason='Post deleted by its author',resolved_at=now(),updated_at=now(),version=version+1 from deleted d where c.target_kind='post' and c.target_id=d.id and c.status<>'resolved' returning c.id,c.target_id),
    case_logs as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_case_closed_by_author_delete','moderation_case',resolved.id::text,${randomUUID()},'Post deleted by its author',jsonb_build_object('publicationState','removed') from resolved returning id),
    attachment_logs as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_media_retired_by_author_delete','media_asset',retired.id::text,${randomUUID()},'Non-restricted post media retired after author deleted the whole post',jsonb_build_object('jobsCanceled',(select count(*) from canceled_jobs)) from retired returning id),
    logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_deleted','public_post',deleted.id::text,${randomUUID()},'Post deleted by its author',jsonb_build_object('repliesCascadeDeleted',true,'restrictedMediaPreserved',${assets.filter(asset=>asset.protected).length}::integer) from deleted left join cleared_text on cleared_text.target_id=deleted.id returning id)
    select deleted.id from deleted join logged on true`;
  if(!rows.length)throw Object.assign(new Error('Post not found'),{status:404,code:'post_not_found'});
  for(const asset of assets){
    if(asset.protected)continue;
    const keys=new Set([asset.quarantine_key,asset.derivative_key,asset.approved_key,asset.poster_key].filter(Boolean));
    if(asset.content_type?.startsWith('video/')){keys.add(`approved/${asset.id}/stream/master.m3u8`);keys.add(`approved/${asset.id}/poster.jpg`);keys.add(`quarantine/posters/${asset.id}.jpg`);}
    const extension=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif'})[asset.content_type];if(extension)keys.add(`quarantine/processed/${asset.id}.${extension}`);
    for(const key of keys){
      try{const bucket=key.startsWith('approved/')?(dependencies.approvedBucket||approvedBucket)():(dependencies.quarantineBucket||quarantineBucket)();if(key.endsWith('/master.m3u8'))await deleteHlsObjects(bucket,key,{remove:dependencies.deleteObject||deleteObject});else await (dependencies.deleteObject||deleteObject)(bucket,key);}
      catch(error){console.error('Deleted post media cleanup deferred',asset.id,error?.code||'storage_cleanup_failed');}
    }
  }
  return json({deleted:true,id:rows[0].id});
}
