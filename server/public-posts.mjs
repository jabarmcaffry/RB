import { randomUUID } from 'node:crypto';
import { database } from './db.mjs';
import { publicSession, rateLimit } from './public-auth.mjs';
import { deliverNotification } from './notification-delivery.mjs';
import { moderateTextAndImages } from './detectors.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function notify(sql,recipient,actor,targetId,kind,text,setting){await deliverNotification(recipient,actor,'post',targetId,kind,text,setting);}

export async function listPublicPosts(request){
  const limit=Math.min(100,Math.max(1,Number(new URL(request.url).searchParams.get('limit')||50)));
  let viewer=null;try{viewer=await publicSession(request);}catch{}
  const rows=await database()`
    with viewer as (select ${viewer?.id||null}::uuid as id)
    select
      p.id,
      p.body as text,
      p.content_blocks,
      p.quoted_post_id as quoted_post,
      case when qp.id is null then null else jsonb_build_object('id',qp.id,'text',qp.body,'author',qa.id,'username',qa.username,'name',qa.display_name,'created',qp.created_at,'ai',qp.ai_assisted,'audience',qp.audience,'edited',(qp.edited_at is not null)) end as quoted_post_data,
      p.account_id as author,
      a.username,
      a.display_name as name,
      p.audience,
      coalesce(media_data.attachments,'[]'::jsonb) as attachments,
      p.ai_assisted as ai,
      (p.edited_at is not null) as edited,
      p.created_at,
      (select count(*)::int from public_post_likes l where l.post_id=p.id) as like_count,
      (v.id is not null and exists(
        select 1 from public_post_likes l where l.post_id=p.id and l.account_id=v.id
      )) as liked_by_viewer,
      (select count(*)::int from public_posts rp join user_accounts rpa on rpa.id=rp.account_id join public_profiles rpp on rpp.account_id=rpa.id where rp.quoted_post_id=p.id and rp.publication_state='published' and rp.audience='everyone' and not rpp.private_account and rpa.status in ('active','warned') and rpa.email_verified_at is not null) as repost_count,
      (select rp.id from public_posts rp where rp.quoted_post_id=p.id and rp.account_id=v.id and rp.publication_state='published' limit 1) as viewer_repost_id,
      coalesce(reply_data.replies,'[]'::jsonb) as replies
    from public_posts p
    join user_accounts a on a.id=p.account_id
    join public_profiles profile on profile.account_id=a.id
    cross join viewer v
    left join public_posts qp on qp.id=p.quoted_post_id and qp.publication_state='published'
    left join user_accounts qa on qa.id=qp.account_id
    left join lateral (select jsonb_agg(jsonb_build_object('id',m.id,'name',pm.display_name,'kind',case when m.content_type like 'video/%' then 'video' else 'image' end,'position',pm.position,'posterUrl',case when m.poster_key is not null then '/api/media/'||m.id::text||'/thumbnail' else null end) order by pm.position) attachments from public_post_media pm join media_assets m on m.id=pm.media_id where pm.post_id=p.id and m.state='published') media_data on true
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id',r.id,
        'post',r.post_id,
        'author',r.account_id,
        'username',ra.username,
        'name',ra.display_name,
        'text',r.body,
        'parent',r.parent_id,
        'created',r.created_at,
        'edited',(r.edited_at is not null),
        'likeCount',(select count(*)::int from public_reply_likes rl where rl.reply_id=r.id),
        'likedByViewer',(v.id is not null and exists(
          select 1 from public_reply_likes rl where rl.reply_id=r.id and rl.account_id=v.id
        ))
      ) order by r.created_at) as replies
      from public_replies r
      join user_accounts ra on ra.id=r.account_id
      where r.post_id=p.id
        and r.publication_state='published'
        and not exists(
          select 1 from public_blocks b
          where v.id is not null
            and ((b.blocker_id=v.id and b.blocked_id=r.account_id)
              or (b.blocker_id=r.account_id and b.blocked_id=v.id))
        )
    ) reply_data on true
    where p.publication_state='published'
      and a.status in ('active','warned')
      and a.email_verified_at is not null
      and (
        (not profile.private_account and p.audience='everyone')
        or (v.id is not null and (
          p.account_id=v.id
          or exists(select 1 from public_follows f where f.requester_id=v.id and f.recipient_id=p.account_id)
        ))
      )
      and not exists(
        select 1 from public_blocks b
        where v.id is not null
          and ((b.blocker_id=v.id and b.blocked_id=p.account_id)
            or (b.blocker_id=p.account_id and b.blocked_id=v.id))
      )
      and (p.quoted_post_id is null or exists(select 1 from public_posts original join user_accounts oa on oa.id=original.account_id join public_profiles op on op.account_id=oa.id where original.id=p.quoted_post_id and original.publication_state='published' and oa.status in ('active','warned') and oa.email_verified_at is not null and ((not op.private_account and original.audience='everyone') or (v.id is not null and (original.account_id=v.id or exists(select 1 from public_follows f where f.requester_id=v.id and f.recipient_id=original.account_id)))) and not exists(select 1 from public_blocks b where v.id is not null and ((b.blocker_id=v.id and b.blocked_id=original.account_id) or (b.blocker_id=original.account_id and b.blocked_id=v.id)))))
    order by p.published_at desc
    limit ${limit}`;
  return json({posts:rows});
}

export async function createPublicPost(request){
  const account=await publicSession(request);await rateLimit(request,account.id,30);let data;try{data=await request.json();}catch{throw Object.assign(new Error('Expected a JSON post'),{status:400,code:'invalid_json'});}
  if(!data||typeof data!=='object'||Array.isArray(data))throw Object.assign(new Error('Expected a JSON post'),{status:400,code:'invalid_json'});
  const id=String(data.id||randomUUID()),text=String(data.text||'').trim(),quoteId=data.quotedPost?String(data.quotedPost):null,isRepost=!!quoteId,audience=data.audience==='followers'||account.post_audience==='followers'?'followers':'everyone';
  if(!uuid.test(id)||(!text&&!isRepost&&!data.attachments?.length)||text.length>2000||quoteId&&!uuid.test(quoteId))throw Object.assign(new Error('Post ID or text is invalid'),{status:400,code:'invalid_post'});
  const attachments=Array.isArray(data.attachments)?data.attachments:[];
  if(attachments.length>8||attachments.some(item=>!item||!uuid.test(String(item.id||''))||!['image','video'].includes(item.kind)||typeof item.name!=='string'||item.name.length>255))throw Object.assign(new Error('Post media attachments are invalid.'),{status:400,code:'invalid_attachments'});
  const contentBlocks=Array.isArray(data.contentBlocks)?data.contentBlocks:(text?[{type:'text',text},...attachments.map((_,position)=>({type:'media',position}))]:attachments.map((_,position)=>({type:'media',position})));
  const mediaPositions=contentBlocks.filter(block=>block?.type==='media').map(block=>block.position),blockTextLength=contentBlocks.filter(block=>block?.type==='text').reduce((sum,block)=>sum+(typeof block.text==='string'?block.text.length:Infinity),0);
  if(contentBlocks.length>100||contentBlocks.some(block=>!block||!['text','media'].includes(block.type)||(block.type==='text'&&(typeof block.text!=='string'||block.text.length>2000))||(block.type==='media'&&(!Number.isSafeInteger(block.position)||block.position<0||block.position>=attachments.length)))||blockTextLength>2000||contentBlocks.filter(block=>block.type==='text').map(block=>block.text).join('\n').trim()!==text||mediaPositions.length!==attachments.length||new Set(mediaPositions).size!==attachments.length||mediaPositions.some(position=>!attachments.some(item=>item.position===position)))throw Object.assign(new Error('Ordered post content is invalid.'),{status:400,code:'invalid_content_blocks'});
  if(attachments.length){const ids=attachments.map(item=>item.id);if(new Set(ids).size!==ids.length)throw Object.assign(new Error('The same media cannot be attached twice.'),{status:400,code:'invalid_attachments'});const owned=await database()`select id,content_type from media_assets where id=any(${ids}::uuid[]) and account_id=${account.id} and (state='held' or (state='published' and approved_key is not null)) and not exists(select 1 from public_post_media pm where pm.media_id=media_assets.id)`;if(owned.length!==attachments.length||owned.some(item=>attachments.find(x=>x.id===item.id)?.kind!==(item.content_type.startsWith('video/')?'video':'image')))throw Object.assign(new Error('Uploads must finish private processing and moderation before they can be attached.'),{status:409,code:'media_not_ready'});}
  const sql=database(),requestId=randomUUID();
  if(isRepost){const source=await sql`select p.id,p.account_id from public_posts p join user_accounts a on a.id=p.account_id join public_profiles profile on profile.account_id=a.id where p.id=${quoteId} and p.publication_state='published' and p.quoted_post_id is null and p.audience='everyone' and not profile.private_account and a.status in ('active','warned') and a.email_verified_at is not null and not exists(select 1 from public_blocks b where (b.blocker_id=${account.id} and b.blocked_id=p.account_id) or (b.blocker_id=p.account_id and b.blocked_id=${account.id})) limit 1`;if(!source.length)throw Object.assign(new Error('This post is unavailable for reposting.'),{status:404,code:'post_not_found'});}
  if(isRepost&&!text){const rows=await sql`with post as (insert into public_posts(id,account_id,body,audience,ai_assisted,quoted_post_id,publication_state,published_at) values (${id},${account.id},'',${audience},false,${quoteId},'published',now()) returning id,quoted_post_id),logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_reposted','public_post',post.id::text,${requestId},'Repost of a published public post',jsonb_build_object('quotedPostId',post.quoted_post_id) from post returning id) select post.id from post join logged on true`;await notify(sql,source[0].account_id,account.id,quoteId,'repost',`${account.display_name} reposted your post.`,'notifyReposts');return json({post:{id,status:'published',quotedPost:quoteId},message:'Repost published.'},201);}
  const rows=await sql`with post as (insert into public_posts(id,account_id,body,content_blocks,audience,ai_assisted,quoted_post_id) values (${id},${account.id},${text},${JSON.stringify(contentBlocks)}::jsonb,${audience},${data.ai===true},${quoteId}) returning id,account_id,body,quoted_post_id), media_links as (insert into public_post_media(post_id,media_id,position,display_name) select post.id,x.id,x.position,x.name from post cross join jsonb_to_recordset(${JSON.stringify(attachments)}::jsonb) as x(id uuid,name text,kind text,position integer) returning post_id), target as (insert into moderation_text_targets(target_kind,target_id,body) select 'post',id,body from post returning target_id), moderation as (insert into moderation_cases(target_kind,target_id,account_id,source,reason_code,priority,status,publication_state) select 'post',id,account_id,'prepublication','automated_text_check','normal','pending','held' from post returning id,target_id), detector as (insert into detector_runs(case_id,provider,model_version,state,required,result_code,safe_summary) select id,'openai',${process.env.OPENAI_MODERATION_MODEL||'omni-moderation-latest'},'pending',true,'queued','Text safety check pending' from moderation returning id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_submitted','public_post',post.id::text,${requestId},'Awaiting required moderation',jsonb_build_object('accountId',post.account_id,'audience',${audience}::text,'quotedPostId',post.quoted_post_id,'mediaCount',${attachments.length}::integer) from post join target on target.target_id=post.id returning id) select post.id,moderation.id case_id from post join moderation on moderation.target_id=post.id join detector on true join logged on true limit 1`;
  try{
    const result=text?await moderateTextAndImages(text):{provider:'openai',model:'not_applicable',flagged:false,scores:{}};
    const state=result.flagged?'flagged':'passed';
    const updated=await sql`with checked as (update detector_runs set state=${state},model_version=${result.model},category_scores=${JSON.stringify({scores:result.scores,categories:result.categories})},result_code=${text?(result.flagged?'flagged':'clear'):'no_text'},safe_summary=${text?(result.flagged?'Flagged for trained reviewer decision':'Post text checked by OpenAI Moderation'):'No text to check; media has its own review'},completed_at=now() where case_id=${rows[0].case_id} and provider='openai' and state='pending' returning case_id), published as (update public_posts p set publication_state='published',published_at=now() from checked c join moderation_cases mc on mc.id=c.case_id where p.id=mc.target_id and ${!result.flagged} and not exists(select 1 from public_post_media pm join media_assets ma on ma.id=pm.media_id where pm.post_id=p.id and ma.state<>'published') returning p.id), resolved as (update moderation_cases c set status=case when ${!result.flagged} then 'resolved' else c.status end,outcome=case when ${!result.flagged} then 'approved' else null end,publication_state=case when ${!result.flagged} and not exists(select 1 from public_post_media pm join media_assets ma on ma.id=pm.media_id where pm.post_id=c.target_id and ma.state<>'published') then 'published' else 'held' end,reason='Required content checks completed',resolved_at=case when ${!result.flagged} then now() else null end,updated_at=now() from checked x where c.id=x.case_id returning c.id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) select ${result.flagged?'post_held_for_review':attachments.length?'post_text_check_passed_media_held':'post_published'},'public_post',${id},${randomUUID()},${result.flagged?'OpenAI flagged the text for review':attachments.length?'Text check passed; media remains unpublished until media approval':'Required OpenAI check passed'},jsonb_build_object('provider',${result.provider}::text,'model',${result.model}::text,'flagged',${result.flagged}::boolean,'mediaCount',${attachments.length}::integer) returning id) select (select id from published limit 1) published_id,(select case_id from checked limit 1) case_id`;
    const published=!!updated[0]?.published_id;
    if(published&&isRepost){const source=await sql`select account_id from public_posts where id=${quoteId}`;if(source.length)await notify(sql,source[0].account_id,account.id,quoteId,'repost',`${account.display_name} reposted your post.`,'notifyReposts');}
    else if(published){const recipients=await sql`select f.recipient_id from public_follows f where f.requester_id=${account.id} and coalesce((select state->'settings'->>'notifyFollowedPosts' from public_account_state where account_id=f.recipient_id),'true')<>'false'`;for(const recipient of recipients)await notify(sql,recipient.recipient_id,account.id,id,'post',`${account.display_name} published a post.`,'notifyFollowedPosts');const mentioned=await sql`select a.id from user_accounts a where a.id<>${account.id} and lower(${text}) like '%@'||lower(a.username)||'%' and coalesce((select state->'settings'->>'notifyMentions' from public_account_state where account_id=a.id),'true')<>'false'`;for(const recipient of mentioned)await notify(sql,recipient.id,account.id,id,'mention',`${account.display_name} mentioned you in a post.`,'notifyMentions');}
    return json({post:{id,status:published?'published':'held',caseId:updated[0]?.case_id},message:published?'Post published after its required text check.':'Post is held for reviewer assessment.'},published?201:202);
  }catch(error){
    const code=String(error?.code||'detector_failed').replace(/[^a-z0-9_-]/gi,'_').slice(0,80);
    await sql`with failed as (update detector_runs set state='failed',result_code=${code},safe_summary='Required automated text check unavailable; post remains unpublished',completed_at=now() where case_id=${rows[0].case_id} and provider='openai' and state='pending' returning case_id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) values ('post_moderation_failed','public_post',${id},${randomUUID()},${code},jsonb_build_object('publicationState','held')) returning id) select 1`;
    return json({post:{id,status:'held',caseId:rows[0].case_id},message:'Post is held because the required moderation check is unavailable.'},202);
  }
}

export async function updatePublicPost(request,id){
  const account=await publicSession(request);await rateLimit(request,account.id,30);if(!uuid.test(id))throw Object.assign(new Error('Post ID is invalid'),{status:400,code:'invalid_post'});
  let data;try{data=await request.json();}catch{throw Object.assign(new Error('Expected a JSON post'),{status:400,code:'invalid_json'});}
  const text=String(data?.text||'').trim();if(!text||text.length>2000)throw Object.assign(new Error('Post text is required and must be 2,000 characters or fewer.'),{status:400,code:'invalid_post'});
  const sql=database(),requestId=randomUUID();
  let contentBlocks=null;
  if(data?.contentBlocks!==undefined){const attached=await sql`select position from public_post_media where post_id=${id} order by position`,positions=Array.isArray(data.contentBlocks)?data.contentBlocks.filter(block=>block?.type==='media').map(block=>block.position):[],textBlocks=Array.isArray(data.contentBlocks)?data.contentBlocks.filter(block=>block?.type==='text'):[],textLength=textBlocks.reduce((sum,block)=>sum+(typeof block.text==='string'?block.text.length:Infinity),0);if(!Array.isArray(data.contentBlocks)||data.contentBlocks.length>100||data.contentBlocks.some(block=>!block||!['text','media'].includes(block.type)||(block.type==='text'&&(typeof block.text!=='string'||block.text.length>2000))||(block.type==='media'&&(!Number.isSafeInteger(block.position)||block.position<0)))||textLength>2000||textBlocks.map(block=>block.text).join('\n').trim()!==text||positions.length!==attached.length||new Set(positions).size!==attached.length||positions.some(position=>!attached.some(item=>item.position===position)))throw Object.assign(new Error('Ordered post content is invalid.'),{status:400,code:'invalid_content_blocks'});contentBlocks=data.contentBlocks;}
  const rows=await sql`with updated as (update public_posts set body=${text},content_blocks=coalesce(${contentBlocks?JSON.stringify(contentBlocks):null}::jsonb,content_blocks),publication_state='held',published_at=null,edited_at=now() where id=${id} and account_id=${account.id} and publication_state='published' returning id,account_id,body,audience), target as (insert into moderation_text_targets(target_kind,target_id,body) select 'post',id,body from updated where true on conflict (target_kind,target_id) do update set body=excluded.body returning target_id), moderation as (insert into moderation_cases(target_kind,target_id,account_id,source,reason_code,priority,status,publication_state) select 'post',id,account_id,'prepublication','author_edit_check','normal','pending','held' from updated returning id,target_id), detector as (insert into detector_runs(case_id,provider,model_version,state,required,result_code,safe_summary) select id,'openai',${process.env.OPENAI_MODERATION_MODEL||'omni-moderation-latest'},'pending',true,'queued','Edited post safety check pending' from moderation returning id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_edit_submitted','public_post',updated.id::text,${requestId},'Awaiting required moderation',jsonb_build_object('audience',updated.audience::text) from updated join target on target.target_id=updated.id join moderation on moderation.target_id=updated.id join detector on true returning id) select updated.id,moderation.id case_id from updated join moderation on moderation.target_id=updated.id join detector on true join logged on true limit 1`;
  if(!rows.length)throw Object.assign(new Error('Post not found or no longer editable'),{status:404,code:'post_not_found'});
  try{
    const result=await moderateTextAndImages(text),state=result.flagged?'flagged':'passed';
    const checked=await sql`with done as (update detector_runs set state=${state},model_version=${result.model},category_scores=${JSON.stringify(result.scores)},result_code=${result.flagged?'flagged':'clear'},safe_summary=${result.flagged?'Edited text flagged for trained reviewer decision':'No categories flagged by OpenAI Moderation'},completed_at=now() where case_id=${rows[0].case_id} and provider='openai' and state='pending' returning case_id), published as (update public_posts p set publication_state='published',published_at=now() from done d join moderation_cases c on c.id=d.case_id where p.id=c.target_id and ${!result.flagged} returning p.id), resolved as (update moderation_cases c set status='resolved',outcome='approved',publication_state='published',reason='Required edited-text check completed',resolved_at=now(),updated_at=now() from done d where c.id=d.case_id and ${!result.flagged} returning c.id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) select ${result.flagged?'post_edit_held_for_review':'post_edited_and_published'},'public_post',${id},${requestId},${result.flagged?'OpenAI flagged the edited text for review':'Required OpenAI check passed'},jsonb_build_object('provider',${result.provider}::text,'model',${result.model}::text,'flagged',${result.flagged}::boolean) returning id) select (select id from published limit 1) published_id`;
    const published=!!checked[0]?.published_id;
    if(published){const recipients=await sql`select f.recipient_id from public_follows f where f.requester_id=${account.id} and coalesce((select state->'settings'->>'notifyFollowedPosts' from public_account_state where account_id=f.recipient_id),'true')<>'false'`;for(const recipient of recipients)await notify(sql,recipient.recipient_id,account.id,id,'post',`${account.display_name} edited a post.`,'notifyFollowedPosts');}
    return json({post:{id,status:published?'published':'held'},message:published?'Post updated and published after its text check.':'Your edit is saved but held for reviewer assessment.'},published?200:202);
  }catch(error){
    const code=String(error?.code||'detector_failed').replace(/[^a-z0-9_-]/gi,'_').slice(0,80);
    await sql`with failed as (update detector_runs set state='failed',result_code=${code},safe_summary='Required edit safety check unavailable; post remains unpublished',completed_at=now() where case_id=${rows[0].case_id} and provider='openai' and state='pending' returning case_id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) values ('post_edit_moderation_failed','public_post',${id},${requestId},${code},jsonb_build_object('publicationState','held')) returning id) select 1`;
    return json({post:{id,status:'held'},message:'Your edit is saved but held because its required moderation check is unavailable.'},202);
  }
}

export async function deletePublicPost(request,id){
  const account=await publicSession(request);await rateLimit(request,account.id,30);if(!uuid.test(id))throw Object.assign(new Error('Post ID is invalid'),{status:400,code:'invalid_post'});
  const rows=await database()`with deleted as (delete from public_posts where id=${id} and account_id=${account.id} returning id), cleared_text as (delete from moderation_text_targets t using deleted d where t.target_kind='post' and t.target_id=d.id returning t.target_id), resolved as (update moderation_cases c set status='resolved',outcome='rejected',publication_state='removed',reason='Post deleted by its author',resolved_at=now(),updated_at=now(),version=version+1 from deleted d where c.target_kind='post' and c.target_id=d.id and c.status<>'resolved' returning c.id,c.target_id), case_logs as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_case_closed_by_author_delete','moderation_case',resolved.id::text,${randomUUID()},'Post deleted by its author',jsonb_build_object('publicationState','removed') from resolved returning id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_deleted','public_post',deleted.id::text,${randomUUID()},'Post deleted by its author',jsonb_build_object('repliesCascadeDeleted',true) from deleted left join cleared_text on cleared_text.target_id=deleted.id returning id) select deleted.id from deleted join logged on true`;
  if(!rows.length)throw Object.assign(new Error('Post not found'),{status:404,code:'post_not_found'});
  return json({deleted:true,id:rows[0].id});
}
