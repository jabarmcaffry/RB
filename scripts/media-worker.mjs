import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { database } from '../server/db.mjs';
import { readApprovedObject, readQuarantinedObject, storeApprovedObject, storeQuarantinedObject } from '../server/storage.mjs';
import { extractVideoPoster, processVideoFastStart } from '../server/media/fast-start.ts';

const sql=database();
const workerId=`render-media-${randomUUID()}`;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function enqueueLegacyVideoRepairs(){
  const rows=await sql`insert into job_outbox(job_type,aggregate_id,idempotency_key,payload) select 'process_upload',m.id,'repair-fresh-start:'||m.id::text,jsonb_build_object('repairApproved',true) from media_assets m where m.state='published' and m.content_type like 'video/%' and m.approved_key is not null and m.processing_version is distinct from 'fresh-start-v1' and not exists(select 1 from job_outbox j where j.idempotency_key='repair-fresh-start:'||m.id::text) on conflict(idempotency_key) do nothing returning id`;
  if(rows.length)console.log(`Queued ${rows.length} previously approved video${rows.length===1?'':'s'} for Fresh Start repair`);
}
async function enqueueMissingVideoPosters(){
  const rows=await sql`insert into job_outbox(job_type,aggregate_id,idempotency_key,payload) select 'process_upload',m.id,'generate-video-poster:'||m.id::text,jsonb_build_object('generatePoster',true) from media_assets m where m.state='published' and m.content_type like 'video/%' and m.approved_key is not null and m.poster_key is null on conflict(idempotency_key) do nothing returning id`;
  if(rows.length)console.log(`Queued opening-frame thumbnails for ${rows.length} existing video${rows.length===1?'':'s'}`);
}
async function claim(){
  const rows=await sql`with candidate as (select id from job_outbox where job_type='process_upload' and ((state in ('queued','retry') and available_at<=now()) or (state='running' and locked_at<now()-interval '10 minutes')) order by created_at for update skip locked limit 1), claimed as (update job_outbox j set state='running',attempts=j.attempts+1,locked_at=now(),updated_at=now() from candidate c where j.id=c.id returning j.id,j.aggregate_id,j.attempts,j.payload) select * from claimed`;
  return rows[0];
}
async function repairPublishedVideo(job){
  const rows=await sql`select id,account_id,quarantine_key,content_type,byte_size,derivative_key,approved_key from media_assets where id=${job.aggregate_id} and state='published' and content_type like 'video/%' and approved_key is not null limit 1`;
  if(!rows.length){await sql`update job_outbox set state='done',locked_at=null,updated_at=now() where id=${job.id}`;return;}
  const media=rows[0],dir=await mkdtemp(join(tmpdir(),'rebur-video-repair-')),source=join(dir,'source'),output=join(dir,'fresh-start.mp4'),poster=join(dir,'poster.jpg');
  const derivativeKey=`quarantine/processed/${media.id}/fresh-start-v1.mp4`,approvedKey=`approved/${media.id}/fresh-start-v1.mp4`;
  try{
    const object=await readQuarantinedObject(media.quarantine_key),bytes=await object.Body.transformToByteArray();
    if(bytes.byteLength!==Number(media.byte_size))throw Object.assign(new Error('Stored original video size did not match its media record'),{code:'repair_source_size_mismatch'});
    await writeFile(source,bytes,{flag:'wx'});
    await processVideoFastStart(source,output);
    const processed=await readFile(output);
    let posterKey=null;try{await extractVideoPoster(output,poster);const posterBytes=await readFile(poster);posterKey=`approved/${media.id}/poster.jpg`;await storeApprovedObject(posterKey,posterBytes,'image/jpeg',posterBytes.byteLength);}catch(error){console.error(`Could not create opening-frame thumbnail for ${media.id}:`,String(error?.message||error).slice(0,180));}
    await storeQuarantinedObject(derivativeKey,processed,'video/mp4',processed.byteLength);
    await storeApprovedObject(approvedKey,processed,'video/mp4',processed.byteLength);
    const updated=await sql`with prior as materialized(select approved_key from media_assets where id=${media.id} and state='published' for update), changed as (update media_assets m set derivative_key=${derivativeKey},approved_key=${approvedKey},poster_key=coalesce(${posterKey},m.poster_key),fast_start_verified_at=now(),processing_version='fresh-start-v1',updated_at=now() from prior where m.id=${media.id} and m.state='published' and m.approved_key=prior.approved_key returning m.id,prior.approved_key previous_key,m.approved_key), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,previous_value,new_value) select 'approved_video_fresh_start_repaired','media_asset',id::text,${randomUUID()},'Fresh Start re-encoded the existing approved video to browser-compatible H.264/AAC with Fast Start',jsonb_build_object('approvedKey',previous_key),jsonb_build_object('approvedKey',approved_key,'posterKey',${posterKey}::text,'processingVersion','fresh-start-v1') from changed returning entity_id), finished as (update job_outbox set state='done',locked_at=null,last_error_code=null,updated_at=now() where id=${job.id} returning id) select changed.id from finished cross join changed cross join logged where logged.entity_id=changed.id::text`;
    if(!updated[0]?.id)console.log(`Skipped video repair ${media.id}: media was no longer published`);
    else console.log(`Fresh Start repaired approved video ${media.id}`);
  }finally{await rm(dir,{recursive:true,force:true});}
}
async function generatePublishedVideoPoster(job){
  const rows=await sql`select id,approved_key from media_assets where id=${job.aggregate_id} and state='published' and content_type like 'video/%' and approved_key is not null and poster_key is null limit 1`;
  if(!rows.length){await sql`update job_outbox set state='done',locked_at=null,updated_at=now() where id=${job.id}`;return;}
  const media=rows[0],dir=await mkdtemp(join(tmpdir(),'rebur-video-poster-')),source=join(dir,'source.mp4'),poster=join(dir,'poster.jpg'),posterKey=`approved/${media.id}/poster.jpg`;
  try{
    const object=await readApprovedObject(media.approved_key),bytes=await object.Body.transformToByteArray();await writeFile(source,bytes,{flag:'wx'});await extractVideoPoster(source,poster);const posterBytes=await readFile(poster);await storeApprovedObject(posterKey,posterBytes,'image/jpeg',posterBytes.byteLength);
    await sql`with changed as (update media_assets set poster_key=${posterKey},updated_at=now() where id=${media.id} and state='published' and poster_key is null returning id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) select 'published_video_thumbnail_generated','media_asset',id::text,${randomUUID()},'Generated a private opening-frame image for approved video preview',jsonb_build_object('posterKey',${posterKey}::text) from changed returning id), finished as (update job_outbox set state='done',locked_at=null,last_error_code=null,updated_at=now() where id=${job.id} returning id) select changed.id from finished cross join changed cross join logged`;
  }finally{await rm(dir,{recursive:true,force:true});}
}
async function processUpload(job){
  const rows=await sql`select m.id,m.quarantine_key,m.content_type,m.byte_size,m.state from media_assets m where m.id=${job.aggregate_id} limit 1`;
  if(!rows.length)throw Object.assign(new Error('Media record missing'),{code:'media_missing'});const media=rows[0];if(!['uploaded','processing'].includes(media.state))throw Object.assign(new Error('Media is not ready for processing'),{code:'invalid_media_state'});
  const dir=await mkdtemp(join(tmpdir(),'rebur-media-'));const source=join(dir,'source'),output=join(dir,'processed.mp4'),poster=join(dir,'poster.jpg');
  try{
    const object=await readQuarantinedObject(media.quarantine_key);const bytes=await object.Body.transformToByteArray();if(bytes.byteLength!==Number(media.byte_size))throw Object.assign(new Error('Stored upload size mismatch'),{code:'size_mismatch'});const originalSha256=createHash('sha256').update(bytes).digest('hex');await sql`update media_assets set sha256=decode(${originalSha256},'hex'),sha256_verified_at=now(),updated_at=now() where id=${media.id}`;await writeFile(source,bytes,{flag:'wx'});
    let derivative=null,processedBytes=bytes.byteLength,fastStart=null;
    if(media.content_type.startsWith('video/')){const result=await processVideoFastStart(source,output);derivative=output;processedBytes=result.bytes;fastStart=new Date();}
    if(derivative){const processed=await readFile(derivative);const derivativeKey=`quarantine/processed/${media.id}.mp4`;await storeQuarantinedObject(derivativeKey,processed,'video/mp4',processed.length);let posterKey=null;try{await extractVideoPoster(derivative,poster);const posterBytes=await readFile(poster);posterKey=`quarantine/posters/${media.id}.jpg`;await storeQuarantinedObject(posterKey,posterBytes,'image/jpeg',posterBytes.byteLength);}catch(error){console.error(`Could not create opening-frame thumbnail for ${media.id}:`,String(error?.message||error).slice(0,180));}const result=await sql`with media as (update media_assets set derivative_key=${derivativeKey},poster_key=${posterKey},state='held',fast_start_verified_at=${fastStart.toISOString()},processing_version='fresh-start-v1',updated_at=now() where id=${media.id} returning id), check_result as (update detector_runs set state='passed',result_code='faststart_verified',safe_summary='MP4 uses browser-compatible H.264/AAC and places moov before media data',completed_at=now() where case_id in(select id from moderation_cases where media_id=${media.id}) and provider='upload_processor' returning id), job as (update job_outbox set state='done',locked_at=null,updated_at=now() where id=${job.id} returning id) select media.id from media join check_result on true join job on true`;if(!result.length)throw new Error('Could not record video processing result');
    }else{const result=await sql`with media as (update media_assets set state='held',processing_version='image-upload-verified-v1',updated_at=now() where id=${media.id} returning id), check_result as (update detector_runs set state='passed',result_code='upload_size_verified',safe_summary='Private image verified and ready for first manual review',completed_at=now() where case_id in(select id from moderation_cases where media_id=${media.id}) and provider='upload_processor' returning id), openai as (update detector_runs set state='pending',result_code='awaiting_precheck',safe_summary='OpenAI image check waits for moderator pre-approval' where case_id in(select id from moderation_cases where media_id=${media.id}) and provider='openai' returning id), job as (update job_outbox set state='done',locked_at=null,updated_at=now() where id=${job.id} returning id) select media.id from media join check_result on true join openai on true join job on true`;if(!result.length)throw new Error('Could not record image processing result');}
  }finally{await rm(dir,{recursive:true,force:true});}
}
async function fail(job,error,repairApproved=false,posterRepair=false){const code=String(error?.code||'processing_failed').replace(/[^a-z0-9_-]/gi,'_').slice(0,80),maintenance=repairApproved||posterRepair;await sql`with failed as (update job_outbox set state=case when attempts>=5 then 'dead' else 'retry' end,available_at=now()+make_interval(secs=>least(3600,15*(2^least(attempts,8)))),locked_at=null,last_error_code=${code},updated_at=now() where id=${job.id} returning aggregate_id,id,state), detector as (update detector_runs d set state='failed',result_code=${code},safe_summary='Upload processing failed; media remains held',completed_at=now() where not ${maintenance} and d.provider='upload_processor' and d.case_id in(select c.id from moderation_cases c join failed f on f.aggregate_id=c.media_id) returning d.id), media as (update media_assets m set state=case when (select state from failed)='dead' then 'failed' else 'held' end,updated_at=now() where not ${maintenance} and m.id=${job.aggregate_id} returning m.id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) values (${posterRepair?'video_poster_generation_failed':repairApproved?'approved_video_fresh_start_failed':'upload_processing_failed'},'media_asset',${job.aggregate_id}::text,${randomUUID()},${code},jsonb_build_object('worker',${workerId}::text,'attempt',${job.attempts}::integer,'repairApproved',${repairApproved}::boolean,'posterRepair',${posterRepair}::boolean)) returning id) select 1`;
}
const once=process.argv.includes('--once');
if(!process.env.DATABASE_URL||!process.env.R2_ENDPOINT_URL)throw new Error('DATABASE_URL and R2 configuration are required for the media worker');
console.log(`Rebur media worker ${workerId} starting`);
await enqueueLegacyVideoRepairs();
await enqueueMissingVideoPosters();
do{const job=await claim();if(!job){if(once)break;await delay(2000);continue;}const repairApproved=job.payload?.repairApproved===true,posterRepair=job.payload?.generatePoster===true;try{if(posterRepair)await generatePublishedVideoPoster(job);else if(repairApproved)await repairPublishedVideo(job);else await processUpload(job);}catch(error){console.error('Media job failed',job.id,error?.code||'processing_failed',String(error?.message||'').slice(0,300));try{await fail(job,error,repairApproved,posterRepair);}catch(failure){console.error('Could not record media job failure',job.id,failure?.code||'failure_recording_failed');}}}while(!once);
