import { randomUUID } from 'node:crypto';
import { database } from './db.mjs';
import { publicSession, rateLimit } from './public-auth.mjs';
import { headQuarantinedObject, presignUpload, quarantineBucket } from './storage.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const acceptedTypes=new Set(['image/jpeg','image/png','image/webp','image/avif','video/mp4','video/quicktime','video/webm']);
const maxBytes=Number(process.env.UPLOAD_MAX_BYTES||104_857_600);
async function input(request){if(Number(request.headers.get('content-length')||0)>8192)throw Object.assign(new Error('Request body too large'),{status:413,code:'payload_too_large'});try{const value=await request.json();if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();return value;}catch{throw Object.assign(new Error('Expected a JSON body'),{status:400,code:'invalid_json'});}}

export async function startPublicUpload(request){
  const account=await publicSession(request),data=await input(request),contentType=String(data.contentType||'').toLowerCase(),byteSize=Number(data.byteSize);
  if(!acceptedTypes.has(contentType)||!Number.isSafeInteger(byteSize)||byteSize<1||byteSize>maxBytes)throw Object.assign(new Error('Unsupported media type or file size'),{status:400,code:'invalid_upload'});
  const purpose=data.purpose??'post';
  if(!['post','profile_photo'].includes(purpose))throw Object.assign(new Error('Unsupported upload purpose'),{status:400});
  if(purpose==='profile_photo'){
    await rateLimit(request,account.id,12);
    if(!['image/jpeg','image/png','image/webp'].includes(contentType)||byteSize>5*1024*1024)
      throw Object.assign(new Error('Choose a JPG, PNG, or WebP photo under 5 MB.'),{status:400});
  }
  const id=randomUUID(),key=`quarantine/${account.id}/${id}`,kind=contentType.startsWith('video/')?'video':'image',sql=database();
  const rows=await sql`with media as (insert into media_assets(id,account_id,quarantine_key,content_type,byte_size,state,purpose) values (${id},${account.id},${key},${contentType},${byteSize},'requested',${purpose}) returning id,account_id,content_type,byte_size), moderation as (insert into moderation_cases(target_kind,target_id,account_id,media_id,source,reason_code,priority,status,publication_state) select ${kind},m.id,m.account_id,m.id,'upload','awaiting_safety_checks','normal','pending','held' from media m returning id), detector as (insert into detector_runs(case_id,provider,model_version,state,required,result_code,safe_summary) select moderation.id,'upload_processor','v1','pending',true,'queued','Upload has not been verified or processed' from moderation union all select moderation.id,'google_content_safety',null::text,'pending',true,'approval_pending','Required approved detector is not configured' from moderation union all select moderation.id,'openai',${process.env.OPENAI_MODERATION_MODEL||'omni-moderation-latest'},'pending',true,'awaiting_precheck','Runs only after the approved safety precheck allows it' from moderation returning id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) select 'media_upload_requested','media_asset',media.id::text,${randomUUID()},'Upload requested',jsonb_build_object('accountId',media.account_id,'contentType',media.content_type,'byteSize',media.byte_size) from media returning id) select media.id,media.content_type,media.byte_size,moderation.id case_id from media join moderation on true join detector on true join logged on true limit 1`;
  try{return json({uploadId:id,caseId:rows[0].case_id,uploadUrl:await presignUpload(key,contentType),requiredHeaders:{'content-type':contentType},expiresIn:300},201);}catch(error){await sql`update media_assets set state='failed',updated_at=now() where id=${id}`;throw error;}
}

export async function completePublicUpload(request){
  const account=await publicSession(request),data=await input(request),id=String(data.uploadId||'');if(!/^[0-9a-f-]{36}$/i.test(id))throw Object.assign(new Error('Invalid upload ID'),{status:400,code:'invalid_upload_id'});
  const sql=database(),rows=await sql`select id,account_id,quarantine_key,content_type,byte_size,state from media_assets where id=${id} and account_id=${account.id} limit 1`;
  if(!rows.length)throw Object.assign(new Error('Upload not found'),{status:404,code:'upload_not_found'});const asset=rows[0];if(asset.state==='uploaded'||asset.state==='processing'||asset.state==='processed'||asset.state==='held')return json({uploadId:id,state:asset.state});if(asset.state!=='requested')throw Object.assign(new Error('Upload is not awaiting completion'),{status:409,code:'upload_conflict'});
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
