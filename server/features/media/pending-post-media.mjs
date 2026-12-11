import { randomUUID } from 'node:crypto';
import { moderateTextAndImages } from '../moderation/detectors.mjs';
import { approvedBucket, deleteObject, presignPrivateRead, quarantineBucket, storeApprovedObject } from '../../infrastructure/object-storage.mjs';
import { deleteHlsObjects } from './hls-objects.mjs';
import { publishPostMediaBeforeReview } from './media-policy.mjs';

// Serving copies are private and separate from the original upload and review copy.
export async function stagePostMedia(sql,media,bytes,poster,dependencies={}){
  const video=media.content_type.startsWith('video/');
  if(!['post','profile_photo'].includes(media.purpose)||(!video&&!publishPostMediaBeforeReview()))return null;
  const [review]=await sql`
    select c.id from moderation_cases c
    where c.media_id=${media.id} and c.source='upload' and not c.restricted
      and c.status in ('pending','reviewing')
      and not exists(select 1 from moderation_cases other where other.media_id=c.media_id and other.restricted)
      and not exists(select 1 from media_assets m join prohibited_media_hashes h on h.sha256=m.sha256 where m.id=c.media_id)
    limit 1
  `;
  if(!review)return null;

  const store=dependencies.store||storeApprovedObject;
  const remove=dependencies.remove||((name)=>deleteObject(approvedBucket(),name));
  if(video){
    const key=`approved/${media.id}/stream/master.m3u8`;
    const posterKey=poster?`approved/${media.id}/poster.jpg`:null;
    const discard=async()=>{
      await deleteHlsObjects(approvedBucket(),key,{remove:async(_bucket,name)=>remove(name)}).catch(()=>{});
      if(posterKey)await remove(posterKey).catch(()=>{});
    };
    try{
      if(poster)await store(posterKey,poster,'image/jpeg',poster.byteLength);
      return {reviewId:review.id,result:null,key,posterKey,discard};
    }catch(error){await discard();throw error;}
  }

  const key=`approved/${media.id}/pending/${randomUUID()}`;
  const posterKey=poster?`${key}/poster.jpg`:null;
  const sign=dependencies.sign||((name)=>presignPrivateRead(approvedBucket(),name));
  const moderate=dependencies.moderate||moderateTextAndImages;
  const discard=async()=>{
    await remove(key).catch(()=>{});
    if(posterKey)await remove(posterKey).catch(()=>{});
  };
  try{
    await store(key,bytes,media.content_type,bytes.byteLength);
    if(poster)await store(posterKey,poster,'image/jpeg',poster.byteLength);
    let result;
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
    return {reviewId:review.id,result,key,posterKey,discard};
  }catch(error){
    await discard();
    throw error;
  }
}

export async function finishProcessedPostMedia(sql,job,media,{derivativeKey,posterKey,videoProcessedAt,stage,removeObject=deleteObject,approvedBucketForCleanup=approvedBucket,quarantineBucketForCleanup=quarantineBucket}){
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
        approved_key=case when exists(select 1 from eligible) and ${!!stage?.key} then ${stage?.key??null} else null end,
        poster_key=case when exists(select 1 from eligible) and ${!!stage?.key} then ${stage?.posterKey??null} else ${posterKey} end,
        state=case when exists(select 1 from eligible) and ${!!stage?.key} then 'published' else 'held' end,
        fast_start_verified_at=null,video_processed_at=${video?videoProcessedAt:null},processing_version=${video?'hls-h264-aac-v1':'image-metadata-stripped-v1'},updated_at=now()
      where m.id=${media.id} and m.state in ('uploaded','processing') and exists(select 1 from finished)
      returning m.id,m.account_id,m.approved_key,m.state
    ), checks as (
      update detector_runs d set state='passed',result_code=${video?'hls_h264_aac_verified':'image_metadata_stripped'},
        safe_summary=${video?'Private HLS renditions validated as H.264 video and AAC audio':'Private image upload re-encoded with metadata removed'},completed_at=now()
      where d.provider='upload_processor' and d.case_id in(
        select c.id from moderation_cases c join processed p on p.id=c.media_id where c.source='upload'
      )
      returning d.id
    ), image_check as (
      update detector_runs d set state=${errorCode?'failed':flagged?'flagged':'passed'},model_version=${result?.model??null},
        category_scores=${JSON.stringify({scores:result?.scores,categories:result?.categories})}::jsonb,
        result_code=${errorCode|| (flagged?'flagged':'clear')},safe_summary=${errorCode?'Image check unavailable; awaiting whole-post review':flagged?'Image flagged for whole-post review':'Metadata-stripped image passed the automated check and is awaiting manual review'},completed_at=now()
      where d.provider='openai' and d.case_id=${stage?.reviewId??null} and ${!!result||!!errorCode} and exists(select 1 from processed)
      returning d.id
    ), signal as (
      insert into moderation_cases(target_kind,target_id,account_id,media_id,source,reason_code,priority,status,publication_state,restricted,reason)
      select 'image',id,account_id,id,'openai_signal','sexual_minors_signal','high','pending','held',true,'Automated child-safety signal; not a finding.'
      from processed where ${restricted} returning id
    ), metadata as (
      insert into restricted_case_metadata(case_id,workflow,preservation_state)
      select id,'provider_signal_assessment','pending' from signal returning case_id
    ), released as (
      update public_posts p set publication_state='published',published_at=coalesce(p.published_at,now())
      where p.publication_state='held'
        and exists(select 1 from public_post_media current_pm join processed current_media on current_media.id=current_pm.media_id where current_pm.post_id=p.id)
        and exists(select 1 from moderation_cases pc join detector_runs pd on pd.case_id=pc.id where pc.target_kind='post' and pc.target_id=p.id and pd.provider='openai' and pd.state='passed')
        and not exists(select 1 from moderation_cases pc where pc.target_kind='post' and pc.target_id=p.id and ((pc.restricted and pc.status<>'resolved') or pc.status='escalated' or pc.outcome='rejected'))
        and not exists(
          select 1 from public_post_media pm join media_assets attached on attached.id=pm.media_id
          left join processed ready on ready.id=attached.id
          where pm.post_id=p.id and (
            (case when ready.id is not null then ready.state else attached.state end)<>'published'
            or (case when ready.id is not null then ready.approved_key else attached.approved_key end) is null
            or exists(
            select 1 from moderation_cases mc where mc.media_id=attached.id and (
              (mc.restricted and mc.status<>'resolved') or mc.status='escalated' or mc.outcome='rejected'
              or (attached.content_type not like 'video/%' and not ${publishPostMediaBeforeReview()} and mc.status<>'resolved')
            )
          ))
        )
      returning p.id
    )
    select p.approved_key,(select count(*) from released) as released_posts from finished f cross join processed p
  `;
  if(!finished){
    const removeUncommitted=async key=>{
      if(!key)return;
      const bucket=key.startsWith('approved/')?approvedBucketForCleanup():quarantineBucketForCleanup();
      if(key.endsWith('/master.m3u8'))await deleteHlsObjects(bucket,key,{remove:removeObject}).catch(()=>{});
      else await removeObject(bucket,key).catch(()=>{});
    };
    await removeUncommitted(derivativeKey);
    await removeUncommitted(posterKey);
  }
  if(stage?.key&&finished?.approved_key!==stage.key)await stage.discard();
}
