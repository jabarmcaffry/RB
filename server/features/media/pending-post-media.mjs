import { randomUUID } from 'node:crypto';
import { moderateTextAndImages } from '../moderation/detectors.mjs';
import { approvedBucket, deleteObject, presignPrivateRead, storeApprovedObject } from '../../infrastructure/object-storage.mjs';
import { publishPostMediaBeforeReview } from './media-policy.mjs';

// Serving copies are private and separate from the original upload and review copy.
export async function stagePostMedia(sql,media,bytes,poster,dependencies={}){
  if(!['post','profile_photo'].includes(media.purpose)||!publishPostMediaBeforeReview())return null;
  const [review]=await sql`
    select c.id from moderation_cases c
    where c.media_id=${media.id} and c.source='upload' and not c.restricted
      and c.status in ('pending','reviewing')
      and not exists(select 1 from moderation_cases other where other.media_id=c.media_id and other.restricted)
      and not exists(select 1 from media_assets m join prohibited_media_hashes h on h.sha256=m.sha256 where m.id=c.media_id)
      and not exists(select 1 from public_post_media pm where pm.media_id=c.media_id)
    limit 1
  `;
  if(!review)return null;

  const video=media.content_type.startsWith('video/');
  const key=`approved/${media.id}/pending/${randomUUID()}`;
  const posterKey=poster?`${key}/poster.jpg`:null;
  const store=dependencies.store||storeApprovedObject;
  const remove=dependencies.remove||((name)=>deleteObject(approvedBucket(),name));
  const sign=dependencies.sign||((name)=>presignPrivateRead(approvedBucket(),name));
  const moderate=dependencies.moderate||moderateTextAndImages;
  const discard=async()=>{
    await remove(key).catch(()=>{});
    if(posterKey)await remove(posterKey).catch(()=>{});
  };
  try{
    await store(key,bytes,video?'video/mp4':media.content_type,bytes.byteLength);
    if(poster)await store(posterKey,poster,'image/jpeg',poster.byteLength);
    let result=null;
    if(!video){
      try{
        result=await moderate([{type:'image_url',image_url:{url:await sign(key)}}]);
        if(typeof result?.flagged!=='boolean')throw new Error('Invalid image check result');
      }catch(error){
        const errorCode=String(error?.code||'detector_failed').replace(/[^a-z0-9_-]/gi,'_').slice(0,80);
        await discard();
        return {reviewId:review.id,result:null,errorCode,key:null,posterKey:null,discard};
      }
      if(result.flagged||result.categories?.sexual||result.categories?.['sexual/minors']){
        await discard();
        return {reviewId:review.id,result,key:null,posterKey:null,discard};
      }
    }
    if(video){await discard();return {reviewId:review.id,result:null,key:null,posterKey:null,discard};}
    return {reviewId:review.id,result,key,posterKey,discard};
  }catch(error){
    await discard();
    throw error;
  }
}

export async function finishProcessedPostMedia(sql,job,media,{derivativeKey,posterKey,fastStart,stage}){
  const result=stage?.result;
  const errorCode=stage?.errorCode;
  const restricted=result?.categories?.['sexual/minors']===true;
  const flagged=!!(result&&(result.flagged||result.categories?.sexual||restricted));
  const video=media.content_type.startsWith('video/');
  const [finished]=await sql`
    with finished as (
      update job_outbox set state='done',locked_at=null,last_error_code=null,updated_at=now()
      where id=${job.id} and attempts=${job.attempts} and state='running' returning id
    ), eligible as (
      select c.id from moderation_cases c
      where c.id=${stage?.reviewId??null} and not c.restricted and c.status in ('pending','reviewing')
        and not exists(select 1 from moderation_cases other where other.media_id=c.media_id and other.restricted)
        and not exists(select 1 from media_assets m join prohibited_media_hashes h on h.sha256=m.sha256 where m.id=c.media_id)
    ), processed as (
      update media_assets m set
        derivative_key=${derivativeKey},
        approved_key=case when exists(select 1 from eligible) then ${stage?.key??null} else null end,
        poster_key=case when exists(select 1 from eligible) and ${!!stage?.key} then ${stage?.posterKey??null} else ${posterKey} end,
        state=case when exists(select 1 from eligible) and ${!!stage?.key} then 'published' else 'held' end,
        fast_start_verified_at=${fastStart},processing_version=${video?'fresh-start-v1':'image-upload-verified-v1'},updated_at=now()
      where m.id=${media.id} and m.state in ('uploaded','processing') and exists(select 1 from finished)
      returning m.id,m.account_id,m.approved_key
    ), checks as (
      update detector_runs d set state='passed',result_code=${video?'faststart_verified':'upload_size_verified'},
        safe_summary=${video?'MP4 uses browser-compatible H.264/AAC with Fast Start':'Private image upload verified'},completed_at=now()
      where d.provider='upload_processor' and d.case_id in(
        select c.id from moderation_cases c join processed p on p.id=c.media_id where c.source='upload'
      )
      returning d.id
    ), image_check as (
      update detector_runs d set state=${errorCode?'failed':flagged?'flagged':'passed'},model_version=${result?.model??null},
        category_scores=${JSON.stringify({scores:result?.scores,categories:result?.categories})}::jsonb,
        result_code=${errorCode|| (flagged?'flagged':'clear')},safe_summary=${errorCode?'Image check unavailable; awaiting whole-post review':flagged?'Image flagged for whole-post review':'Image passed the automated check and is awaiting manual review'},completed_at=now()
      where d.provider='openai' and d.case_id=${stage?.reviewId??null} and ${!!result||!!errorCode} and exists(select 1 from processed)
      returning d.id
    ), signal as (
      insert into moderation_cases(target_kind,target_id,account_id,media_id,source,reason_code,priority,status,publication_state,restricted,reason)
      select 'image',id,account_id,id,'openai_signal','sexual_minors_signal','high','pending','held',true,'Automated child-safety signal; not a finding.'
      from processed where ${restricted} returning id
    ), metadata as (
      insert into restricted_case_metadata(case_id,workflow,preservation_state)
      select id,'provider_signal_assessment','pending' from signal returning case_id
    ), restricted_check as (
      insert into detector_runs(case_id,provider,state,required,result_code,safe_summary)
      select id,'google_content_safety','pending',true,'approval_pending','Awaiting approved Google integration' from signal returning case_id
    )
    select p.approved_key from finished f cross join processed p
  `;
  if(stage?.key&&finished?.approved_key!==stage.key)await stage.discard();
}
