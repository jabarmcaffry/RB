import {randomUUID} from 'node:crypto';
import {publishPostMediaBeforeReview} from '../media/media-policy.mjs';

// Cleared posts can be public while a whole-post review remains open.
export async function publishPostForReview(sql,{id,caseId,result,error}){
  const failed=!result,flagged=!!result?.flagged,restricted=result?.categories?.['sexual/minors']===true;
  const code=failed?String(error?.code||'detector_failed').replace(/[^a-z0-9_-]/gi,'_').slice(0,80):flagged?'flagged':'clear';
  const [publication]=await sql`
    with checked as (
      update detector_runs set state=${failed?'failed':flagged?'flagged':'passed'},model_version=${result?.model??null},
        category_scores=${JSON.stringify({scores:result?.scores,categories:result?.categories})}::jsonb,
        result_code=${code},safe_summary=${failed?'Automated check unavailable; awaiting whole-post review':flagged?'Flagged for whole-post review':'Automated check completed; awaiting whole-post review'},completed_at=now()
      where case_id=${caseId} and provider='openai' and state='pending' returning case_id
    ), published as (
      update public_posts p set publication_state='published',published_at=coalesce(p.published_at,now())
      where p.id=${id} and p.publication_state<>'removed' and not ${restricted||flagged||failed} and not p.search_only
        and exists(select 1 from moderation_cases c where c.id=${caseId} and c.status in ('pending','reviewing') and not c.restricted)
        and not exists(select 1 from moderation_cases c where c.target_kind='post' and c.target_id=p.id and (c.restricted and c.status<>'resolved' or c.status='escalated' or c.outcome='rejected'))
        and not exists(
          select 1 from public_post_media pm join media_assets m on m.id=pm.media_id
          where pm.post_id=p.id and (m.state<>'published' or m.approved_key is null or exists(
            select 1 from moderation_cases c where c.media_id=m.id and (c.restricted and c.status<>'resolved' or c.status='escalated' or c.outcome='rejected' or (m.content_type not like 'video/%' and not ${publishPostMediaBeforeReview()} and c.status<>'resolved'))
          ))
        )
      returning p.id
    ), queued as (
      update moderation_cases c set source='postpublication',reason='Awaiting whole-post review',
        priority=case when ${flagged||failed} then 'high' else c.priority end,updated_at=now()
      where c.id=${caseId} and c.status in ('pending','reviewing') returning c.id
    ), logged as (
      insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value)
      select 'post_queued_for_review','public_post',${id},${randomUUID()},'Post submitted for whole-post review',
        jsonb_build_object('published',exists(select 1 from published),'checkState',${failed?'failed':flagged?'flagged':'passed'}::text)
      from queued returning id
    )
    select exists(select 1 from published) published from logged
  `;
  return publication?.published===true;
}
