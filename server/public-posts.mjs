import { randomUUID } from 'node:crypto';
import { database } from './db.mjs';
import { publicSession, rateLimit } from './public-auth.mjs';
import { moderateTextAndImages } from './detectors.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listPublicPosts(request){
  const limit=Math.min(100,Math.max(1,Number(new URL(request.url).searchParams.get('limit')||50)));
  let viewer=null;try{viewer=await publicSession(request);}catch{}
  const rows=await database()`
    with viewer as (select ${viewer?.id||null}::uuid as id)
    select
      p.id,
      p.body as text,
      p.account_id as author,
      a.username,
      a.display_name as name,
      p.audience,
      p.ai_assisted as ai,
      (p.edited_at is not null) as edited,
      p.created_at,
      (select count(*)::int from public_post_likes l where l.post_id=p.id) as like_count,
      (v.id is not null and exists(
        select 1 from public_post_likes l where l.post_id=p.id and l.account_id=v.id
      )) as liked_by_viewer,
      coalesce(reply_data.replies,'[]'::jsonb) as replies
    from public_posts p
    join user_accounts a on a.id=p.account_id
    join public_profiles profile on profile.account_id=a.id
    cross join viewer v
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
    order by p.published_at desc
    limit ${limit}`;
  return json({posts:rows});
}

export async function createPublicPost(request){
  const account=await publicSession(request);await rateLimit(request,account.id,30);let data;try{data=await request.json();}catch{throw Object.assign(new Error('Expected a JSON post'),{status:400,code:'invalid_json'});}
  if(!data||typeof data!=='object'||Array.isArray(data))throw Object.assign(new Error('Expected a JSON post'),{status:400,code:'invalid_json'});
  const id=String(data.id||randomUUID()),text=String(data.text||'').trim(),audience=data.audience==='followers'||account.post_audience==='followers'?'followers':'everyone';
  if(!uuid.test(id)||!text||text.length>2000)throw Object.assign(new Error('Post ID or text is invalid'),{status:400,code:'invalid_post'});
  if(data.attachments?.length)throw Object.assign(new Error('Media posts stay in private quarantine until the required detector workflow is connected.'),{status:409,code:'media_publication_held'});
  const sql=database(),requestId=randomUUID();
  const rows=await sql`with post as (insert into public_posts(id,account_id,body,audience,ai_assisted) values (${id},${account.id},${text},${audience},${data.ai===true}) returning id,account_id,body), target as (insert into moderation_text_targets(target_kind,target_id,body) select 'post',id,body from post returning target_id), moderation as (insert into moderation_cases(target_kind,target_id,account_id,source,reason_code,priority,status,publication_state) select 'post',id,account_id,'prepublication','automated_text_check','normal','pending','held' from post returning id,target_id), detector as (insert into detector_runs(case_id,provider,model_version,state,required,result_code,safe_summary) select id,'openai',${process.env.OPENAI_MODERATION_MODEL||'omni-moderation-latest'},'pending',true,'queued','Text safety check pending' from moderation returning id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_submitted','public_post',post.id::text,${requestId},'Awaiting required moderation',jsonb_build_object('accountId',post.account_id,'audience',${audience}::text) from post join target on target.target_id=post.id returning id) select post.id,moderation.id case_id from post join moderation on moderation.target_id=post.id join detector on true join logged on true limit 1`;
  try{
    const result=await moderateTextAndImages(text);
    const state=result.flagged?'flagged':'passed';
    const updated=await sql`with checked as (update detector_runs set state=${state},model_version=${result.model},category_scores=${JSON.stringify(result.scores)},result_code=${result.flagged?'flagged':'clear'},safe_summary=${result.flagged?'Flagged for trained reviewer decision':'No categories flagged by OpenAI Moderation'},completed_at=now() where case_id=${rows[0].case_id} and provider='openai' and state='pending' returning case_id), published as (update public_posts p set publication_state='published',published_at=now() from checked c join moderation_cases mc on mc.id=c.case_id where p.id=mc.target_id and ${!result.flagged} returning p.id), resolved as (update moderation_cases c set status='resolved',outcome='approved',publication_state='published',reason='Required automated text check completed',resolved_at=now(),updated_at=now() from checked x where c.id=x.case_id and ${!result.flagged} returning c.id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) select ${result.flagged?'post_held_for_review':'post_published'},'public_post',${id},${randomUUID()},${result.flagged?'OpenAI flagged the text for review':'Required OpenAI check passed'},jsonb_build_object('provider',${result.provider}::text,'model',${result.model}::text,'flagged',${result.flagged}::boolean) returning id) select (select id from published limit 1) published_id,(select case_id from checked limit 1) case_id`;
    const published=!!updated[0]?.published_id;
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
  const rows=await sql`with updated as (update public_posts set body=${text},publication_state='held',published_at=null,edited_at=now() where id=${id} and account_id=${account.id} and publication_state='published' returning id,account_id,body,audience), target as (insert into moderation_text_targets(target_kind,target_id,body) select 'post',id,body from updated on conflict (target_kind,target_id) do update set body=excluded.body returning target_id), moderation as (insert into moderation_cases(target_kind,target_id,account_id,source,reason_code,priority,status,publication_state) select 'post',id,account_id,'prepublication','author_edit_check','normal','pending','held' from updated returning id,target_id), detector as (insert into detector_runs(case_id,provider,model_version,state,required,result_code,safe_summary) select id,'openai',${process.env.OPENAI_MODERATION_MODEL||'omni-moderation-latest'},'pending',true,'queued','Edited post safety check pending' from moderation returning id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${account.id}::text,'post_edit_submitted','public_post',updated.id::text,${requestId},'Awaiting required moderation',jsonb_build_object('audience',updated.audience::text) from updated join target on target.target_id=updated.id join moderation on moderation.target_id=updated.id join detector on true returning id) select updated.id,moderation.id case_id from updated join moderation on moderation.target_id=updated.id join detector on true join logged on true limit 1`;
  if(!rows.length)throw Object.assign(new Error('Post not found or no longer editable'),{status:404,code:'post_not_found'});
  try{
    const result=await moderateTextAndImages(text),state=result.flagged?'flagged':'passed';
    const checked=await sql`with done as (update detector_runs set state=${state},model_version=${result.model},category_scores=${JSON.stringify(result.scores)},result_code=${result.flagged?'flagged':'clear'},safe_summary=${result.flagged?'Edited text flagged for trained reviewer decision':'No categories flagged by OpenAI Moderation'},completed_at=now() where case_id=${rows[0].case_id} and provider='openai' and state='pending' returning case_id), published as (update public_posts p set publication_state='published',published_at=now() from done d join moderation_cases c on c.id=d.case_id where p.id=c.target_id and ${!result.flagged} returning p.id), resolved as (update moderation_cases c set status='resolved',outcome='approved',publication_state='published',reason='Required edited-text check completed',resolved_at=now(),updated_at=now() from done d where c.id=d.case_id and ${!result.flagged} returning c.id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) select ${result.flagged?'post_edit_held_for_review':'post_edited_and_published'},'public_post',${id},${requestId},${result.flagged?'OpenAI flagged the edited text for review':'Required OpenAI check passed'},jsonb_build_object('provider',${result.provider}::text,'model',${result.model}::text,'flagged',${result.flagged}::boolean) returning id) select (select id from published limit 1) published_id`;
    const published=!!checked[0]?.published_id;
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
