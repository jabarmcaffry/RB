import { randomUUID } from 'node:crypto';
import { database } from '../../infrastructure/database.mjs';
import {publicSession} from './auth.mjs';
import {rateLimit} from '../../features/auth/rate-limit.mjs';
import { headQuarantinedObject, presignUpload, quarantineBucket } from '../../infrastructure/object-storage.mjs';
import limits from '../../../src/shared/runtime/content-limits.json' with {type:'json'};

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const acceptedTypes=new Set(['image/jpeg','image/png','image/webp','image/avif','video/mp4','video/quicktime','video/webm']);
function configuredByteLimit(name,fallback){const value=Number(process.env[name]);return Number.isSafeInteger(value)&&value>0?value:fallback;}
export function publicUploadByteLimit(contentType){return contentType.startsWith('video/')?configuredByteLimit('UPLOAD_MAX_VIDEO_BYTES',limits.publicPostVideoMaxBytes):configuredByteLimit('UPLOAD_MAX_BYTES',limits.publicPostImageMaxBytes);}
export function isPublicUploadSizeAllowed(contentType,byteSize){return Number.isSafeInteger(byteSize)&&byteSize>=1&&byteSize<=publicUploadByteLimit(contentType);}
async function input(request){if(Number(request.headers.get('content-length')||0)>8192)throw Object.assign(new Error('Request body too large'),{status:413,code:'payload_too_large'});try{const value=await request.json();if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();return value;}catch{throw Object.assign(new Error('Expected a JSON body'),{status:400,code:'invalid_json'});}}

export async function startPublicUpload(request){
  const account=await publicSession(request),data=await input(request),contentType=String(data.contentType||'').toLowerCase(),byteSize=Number(data.byteSize);
  if(!acceptedTypes.has(contentType)||!isPublicUploadSizeAllowed(contentType,byteSize))throw Object.assign(new Error('Unsupported media type or file size'),{status:400,code:'invalid_upload'});
  const purpose=data.purpose??'post';
  if(!['post','profile_photo'].includes(purpose))throw Object.assign(new Error('Unsupported upload purpose'),{status:400});
  if(purpose==='profile_photo'){
    await rateLimit(request,account.id,12);
    if(!['image/jpeg','image/png','image/webp'].includes(contentType)||byteSize>5*1024*1024)
      throw Object.assign(new Error('Choose a JPG, PNG, or WebP photo under 5 MB.'),{status:400});
  }
  const id=randomUUID(),key=`quarantine/${account.id}/${id}`,kind=contentType.startsWith('video/')?'video':'image',sql=database();
  const rows=await sql`with media as (insert into media_assets(id,account_id,quarantine_key,content_type,byte_size,state,purpose) values (${id},${account.id},${key},${contentType},${byteSize},'requested',${purpose}) returning id,account_id,content_type,byte_size), moderation as (insert into moderation_cases(target_kind,target_id,account_id,media_id,source,reason_code,priority,status,publication_state) select ${kind},m.id,m.account_id,m.id,'upload','awaiting_safety_checks','normal','pending','held' from media m returning id), detector as (insert into detector_runs(case_id,provider,model_version,state,required,result_code,safe_summary) select moderation.id,'upload_processor','v1','pending',true,'queued','Upload has not been verified or processed' from moderation union all select moderation.id,'openai',${process.env.OPENAI_MODERATION_MODEL||'omni-moderation-latest'},case when ${kind}='video' then 'not_applicable' else 'pending' end,${kind!=='video'},case when ${kind}='video' then 'video_not_supported' else 'awaiting_precheck' end,case when ${kind}='video' then 'OpenAI moderation does not process video; HLS validation and whole-post human review apply' else 'Runs only after the approved safety precheck allows it' end from moderation returning id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) select 'media_upload_requested','media_asset',media.id::text,${randomUUID()},'Upload requested',jsonb_build_object('accountId',media.account_id,'contentType',media.content_type,'byteSize',media.byte_size) from media returning id) select media.id,media.content_type,media.byte_size,moderation.id case_id from media join moderation on true join detector on true join logged on true limit 1`;
  try{return json({uploadId:id,caseId:rows[0].case_id,uploadUrl:await presignUpload(key,contentType),requiredHeaders:{'content-type':contentType},expiresIn:300},201);}catch(error){await sql`update media_assets set state='failed',updated_at=now() where id=${id}`;throw error;}
}

export async function completePublicUpload(request){
  const account=await publicSession(request),data=await input(request),id=String(data.uploadId||'');if(!/^[0-9a-f-]{36}$/i.test(id))throw Object.assign(new Error('Invalid upload ID'),{status:400,code:'invalid_upload_id'});
  const sql=database(),rows=await sql`select id,account_id,quarantine_key,content_type,byte_size,state from media_assets where id=${id} and account_id=${account.id} limit 1`;
  if(!rows.length)throw Object.assign(new Error('Upload not found'),{status:404,code:'upload_not_found'});const asset=rows[0];if(['uploaded','processing','processed','held','published'].includes(asset.state))return json({uploadId:id,state:asset.state});if(asset.state!=='requested')throw Object.assign(new Error('Upload is not awaiting completion'),{status:409,code:'upload_conflict'});
  const head=await headQuarantinedObject(asset.quarantine_key);if(Number(head.ContentLength)!==Number(asset.byte_size)||String(head.ContentType||'').toLowerCase()!==asset.content_type)throw Object.assign(new Error('Uploaded object size or content type did not match the request'),{status:400,code:'upload_mismatch'});
  const updated=await sql`with media as (update media_assets set state='uploaded',received_at=now(),sha256=decode(coalesce(${head.ChecksumSHA256||''},''),'base64'),updated_at=now() where id=${id} and account_id=${account.id} and state='requested' returning id), queued as (insert into job_outbox(job_type,aggregate_id,idempotency_key,payload) select 'process_upload',media.id,'process-upload:'||media.id::text,jsonb_build_object('bucket',${quarantineBucket()}::text) from media where true on conflict(idempotency_key) do nothing returning id), detector as (update detector_runs d set state='pending',result_code='queued',safe_summary='Upload processing queued' where d.case_id in(select id from moderation_cases where media_id=${id}) and d.provider='upload_processor' and exists(select 1 from queued) returning id), audit as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) select 'media_upload_completed','media_asset',m.id::text,${randomUUID()},'Quarantine object verified',jsonb_build_object('byteSize',${Number(head.ContentLength)}::bigint,'contentType',${asset.content_type}::text) from media_assets m where m.id=${id} and m.state='uploaded' returning id) select m.state from media_assets m where m.id=${id}`;
  return json({uploadId:id,state:updated[0]?.state||'uploaded',publicationState:'held'});
}

export async function resumePublicUpload(request,id){
  const account=await publicSession(request);if(!/^[0-9a-f-]{36}$/i.test(id))throw Object.assign(new Error('Invalid upload ID'),{status:400,code:'invalid_upload_id'});
  const rows=await database()`select id,quarantine_key,content_type,state from media_assets where id=${id} and account_id=${account.id} limit 1`;
  if(!rows.length)throw Object.assign(new Error('Upload not found'),{status:404,code:'upload_not_found'});
  const asset=rows[0];if(asset.state!=='requested')return json({uploadId:id,state:asset.state});
  return json({uploadId:id,state:asset.state,uploadUrl:await presignUpload(asset.quarantine_key,asset.content_type),requiredHeaders:{'content-type':asset.content_type},expiresIn:300});
}

export async function publicUploadStatus(request,id){
  const account=await publicSession(request);if(!/^[0-9a-f-]{36}$/i.test(id))throw Object.assign(new Error('Invalid upload ID'),{status:400,code:'invalid_upload_id'});
  const rows=await database()`select id,state,content_type from media_assets where id=${id} and account_id=${account.id} limit 1`;
  if(!rows.length)return json({error:'Upload not found'},404);
  return json({uploadId:rows[0].id,state:rows[0].state,kind:rows[0].content_type.startsWith('video/')?'video':'image'});
}

export async function retryPublicPostMedia(request,postId,dependencies={}){
  const account=await (dependencies.session||publicSession)(request);
  await (dependencies.rateLimit||rateLimit)(request,account.id,10);
  if(!/^[0-9a-f-]{36}$/i.test(postId))throw Object.assign(new Error('Post ID is invalid'),{status:400,code:'invalid_post'});
  const sql=dependencies.sql||database();
  const restricted=await sql`select exists(select 1 from public_posts p join public_post_media pm on pm.post_id=p.id join moderation_cases c on c.media_id=pm.media_id left join restricted_case_metadata r on r.case_id=c.id where p.id=${postId} and p.account_id=${account.id} and c.restricted and (c.status<>'resolved' or not (r.reporting_status in ('submitted','not_reportable') and r.reporting_decided_at is not null and r.preservation_state in ('preserved','not_required') and (r.reporting_status<>'submitted' or (r.retention_until is not null and coalesce(jsonb_array_length(r.preservation_manifest),0)>0)))) ) protected`;
  if(restricted[0]?.protected)throw Object.assign(new Error('This post cannot be retried while a restricted safety case is protected.'),{status:409,code:'restricted_case_protection'});
  const current=await sql`select p.id,m.id media_id,m.state,j.state job_state,(j.state='running' and (j.locked_at is null or j.locked_at<now()-interval '10 minutes')) stale_job from public_posts p join public_post_media pm on pm.post_id=p.id join media_assets m on m.id=pm.media_id left join lateral (select state,locked_at from job_outbox where job_type='process_upload' and aggregate_id=m.id and coalesce(payload->>'generatePoster','false')<>'true' and coalesce(payload->>'stripPublishedImageMetadata','false')<>'true' order by created_at desc limit 1) j on true where p.id=${postId} and p.account_id=${account.id} and p.publication_state='held' order by pm.position`;
  if(!current.length)throw Object.assign(new Error('Post not found or not eligible for processing retry.'),{status:404,code:'post_not_found'});
  const hasFailed=current.some(row=>row.state==='failed'||row.job_state==='dead'||row.stale_job===true);
  const hasActive=current.some(row=>['queued','retry'].includes(row.job_state)||row.job_state==='running'&&row.stale_job!==true&&row.state!=='failed');
  if(!hasFailed&&hasActive)return json({postId,status:'processing',message:'This post is already processing.'},202);
  if(!hasFailed)throw Object.assign(new Error('There are no failed attachments to retry.'),{status:409,code:'nothing_to_retry'});
  const result=await sql`with target as (
      select m.id media_id,j.id job_id,j.state job_state,j.locked_at from public_posts p join public_post_media pm on pm.post_id=p.id join media_assets m on m.id=pm.media_id
      left join lateral (select id,state,locked_at from job_outbox where job_type='process_upload' and aggregate_id=m.id and coalesce(payload->>'generatePoster','false')<>'true' and coalesce(payload->>'stripPublishedImageMetadata','false')<>'true' order by created_at desc limit 1) j on true
      where p.id=${postId} and p.account_id=${account.id} and p.publication_state='held'
        and (m.state='failed' or m.state in ('processing','uploaded') and (j.state='dead' or j.state='running' and (j.locked_at is null or j.locked_at<now()-interval '10 minutes')))
        and (j.state is distinct from 'running' or j.locked_at is null or j.locked_at<now()-interval '10 minutes')
        and not exists(select 1 from moderation_cases c left join restricted_case_metadata r on r.case_id=c.id where c.media_id=m.id and c.restricted and (c.status<>'resolved' or not (r.reporting_status in ('submitted','not_reportable') and r.reporting_decided_at is not null and r.preservation_state in ('preserved','not_required') and (r.reporting_status<>'submitted' or (r.retention_until is not null and coalesce(jsonb_array_length(r.preservation_manifest),0)>0)))))
    ), restarted as (
      update media_assets m set state='uploaded',updated_at=now() from target t where m.id=t.media_id and (m.state='failed' or m.state in ('processing','uploaded')) returning m.id
    ), reset_jobs as (
      update job_outbox j set state='queued',attempts=0,available_at=now(),locked_at=null,last_error_code=null,updated_at=now()
      from target t join restarted r on r.id=t.media_id where j.id=t.job_id and j.state in ('dead','done','queued','retry','running') returning j.aggregate_id
    ), new_jobs as (
      insert into job_outbox(job_type,aggregate_id,idempotency_key,payload)
      select 'process_upload',r.id,'author-retry-process-upload:'||r.id::text||':'||gen_random_uuid()::text,'{}'::jsonb
      from restarted r where not exists(select 1 from target t where t.media_id=r.id and t.job_id is not null)
      returning aggregate_id
    ), detectors as (
      update detector_runs d set state='pending',result_code='queued',safe_summary='Author requested retry; existing attachment processing resumed',completed_at=null
      where d.provider='upload_processor' and d.state='failed' and d.case_id in(select c.id from moderation_cases c join restarted r on r.id=c.media_id) returning d.id
    ), logged as (
      insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value)
      select ${account.id}::text,'author_retried_post_media','media_asset',r.id::text,${randomUUID()},'Author retried processing for an existing post attachment',jsonb_build_object('postId',${postId}::text)
      from restarted r returning id
    ) select (select count(*)::int from restarted) retried_count`;
  const count=Number(result[0]?.retried_count||0);
  if(!count)throw Object.assign(new Error('No failed attachments could be retried.'),{status:409,code:'nothing_to_retry'});
  return json({postId,status:'processing',retried:count,message:'Retry queued for the existing post attachments.'},202);
}
