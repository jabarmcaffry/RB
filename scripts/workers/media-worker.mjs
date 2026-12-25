import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { database } from '../../server/infrastructure/database.mjs';
import { approvedBucket, readApprovedObject, readQuarantinedObject, storeApprovedObject, storeQuarantinedObject } from '../../server/infrastructure/object-storage.mjs';
import { extractVideoPoster, isPermanentVideoValidationError, stripImageMetadata } from '../../server/features/media/fast-start.ts';
import { processVideoHls } from '../../server/features/media/hls.ts';
import { deleteHlsObjects } from '../../server/features/media/hls-objects.mjs';
import { finishProcessedPostMedia, stagePostMedia } from '../../server/features/media/pending-post-media.mjs';
import { processLegacyPublishedImage } from '../../server/features/media/legacy-image-cleanup.mjs';
import { cleanupAbandonedWorkerTempDirectories, createWorkerTempDirectory, streamObjectBodyToFile } from './worker-io.mjs';
import { claimNextMediaJob } from './worker-jobs.mjs';
import { createIdleWaiter, nextMediaJobDelay } from './idle-wait.mjs';

const sql=database();
const workerId=`render-media-${randomUUID()}`;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const imageExtension=type=>({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif'})[type]||'unsupported';
async function reportProgress(job,stage){await sql`update job_outbox set payload=coalesce(payload,'{}'::jsonb)||jsonb_build_object('progressStage',${stage}::text,'progressAt',now()),updated_at=now() where id=${job.id} and state='running' and attempts=${job.attempts}`;}
async function enqueueMissingVideoPosters(){
  const rows=await sql`insert into job_outbox(job_type,aggregate_id,idempotency_key,payload) select 'process_upload',m.id,'generate-video-poster:'||m.id::text,jsonb_build_object('generatePoster',true) from media_assets m where m.state='published' and m.content_type like 'video/%' and m.approved_key is not null and m.approved_key not like '%/master.m3u8' and m.poster_key is null on conflict(idempotency_key) do nothing returning id`;
  if(rows.length)console.log(`Queued opening-frame thumbnails for ${rows.length} existing video${rows.length===1?'':'s'}`);
}
async function claim(){
  return claimNextMediaJob(sql);
}
async function generatePublishedVideoPoster(job){
  const rows=await sql`select id,approved_key,byte_size from media_assets where id=${job.aggregate_id} and state='published' and content_type like 'video/%' and approved_key is not null and approved_key not like '%/master.m3u8' and poster_key is null limit 1`;
  if(!rows.length){await sql`update job_outbox set state='done',locked_at=null,updated_at=now() where id=${job.id}`;return;}
  const media=rows[0],dir=await createWorkerTempDirectory('rebur-video-poster-'),source=join(dir,'source.mp4'),poster=join(dir,'poster.jpg'),posterKey=`approved/${media.id}/poster.jpg`;
  try{
    const object=await readApprovedObject(media.approved_key);await streamObjectBodyToFile(object.Body,source,media.byte_size);await extractVideoPoster(source,poster);const posterBytes=await readFile(poster);await storeApprovedObject(posterKey,posterBytes,'image/jpeg',posterBytes.byteLength);
    await sql`with changed as (update media_assets set poster_key=${posterKey},updated_at=now() where id=${media.id} and state='published' and poster_key is null returning id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) select 'published_video_thumbnail_generated','media_asset',id::text,${randomUUID()},'Generated a private opening-frame image for approved video preview',jsonb_build_object('posterKey',${posterKey}::text) from changed returning id), finished as (update job_outbox set state='done',locked_at=null,last_error_code=null,updated_at=now() where id=${job.id} returning id) select changed.id from finished cross join changed cross join logged`;
  }finally{await rm(dir,{recursive:true,force:true});}
}
async function processUpload(job){
  const [media]=await sql`
    update media_assets set state='processing',updated_at=now() where id=${job.aggregate_id}
      and (state in ('uploaded','processing') or (state='held' and processing_version is null and ${job.attempts}>1))
    returning id,quarantine_key,content_type,byte_size,purpose
  `;
  if(!media){
    await sql`update job_outbox set state='done',locked_at=null,updated_at=now() where id=${job.id} and attempts=${job.attempts}`;
    return;
  }
  const dir=await createWorkerTempDirectory('rebur-media-');
  let stage=null,derivativeKey=null;
  try{
    await reportProgress(job,'downloading_source');
    const object=await readQuarantinedObject(media.quarantine_key),video=media.content_type.startsWith('video/');
    let bytes=null,source=null,originalSha256;
    if(video){
      source=join(dir,'source');
      originalSha256=(await streamObjectBodyToFile(object.Body,source,media.byte_size)).sha256;
    }else{
      bytes=await object.Body.transformToByteArray();
      if(bytes.byteLength!==Number(media.byte_size))throw Object.assign(new Error('Stored upload size mismatch'),{code:'size_mismatch'});
      originalSha256=createHash('sha256').update(bytes).digest('hex');
    }
    await sql`update media_assets set sha256=decode(${originalSha256},'hex'),sha256_verified_at=now(),updated_at=now() where id=${media.id} and state='processing'`;
    await reportProgress(job,'source_verified');
    let processed=bytes,posterKey=null,posterBytes=null,videoProcessedAt=null;
    if(video){
      const hlsDirectory=join(dir,'hls'),poster=join(dir,'poster.jpg');
      await reportProgress(job,'transcoding_hls');
      derivativeKey=`approved/${media.id}/stream/master.m3u8`;
      const hls=await processVideoHls(source,hlsDirectory,{onRenditionStart:async()=>reportProgress(job,'transcoding_hls'),onRendition:async(rendition,files)=>{
        await reportProgress(job,'uploading_hls');
        const segment=await stat(files.segmentPath);
        await storeApprovedObject(`approved/${media.id}/stream/${rendition.quality}/stream.ts`,createReadStream(files.segmentPath),'video/mp2t',segment.size);
        const playlist=await stat(files.playlistPath);
        await storeApprovedObject(`approved/${media.id}/stream/${rendition.quality}/index.m3u8`,createReadStream(files.playlistPath),'application/vnd.apple.mpegurl',playlist.size);
      }});
      videoProcessedAt=new Date().toISOString();
      processed=Buffer.alloc(0);
      await reportProgress(job,'uploading_hls');
      const master=await stat(hls.masterPath);
      await storeApprovedObject(derivativeKey,createReadStream(hls.masterPath),'application/vnd.apple.mpegurl',master.size);
      try{
        await reportProgress(job,'generating_video_poster');
        await extractVideoPoster(source,poster);
        const frame=await readFile(poster),key=`quarantine/posters/${media.id}.jpg`;
        await storeQuarantinedObject(key,frame,'image/jpeg',frame.byteLength);
        posterBytes=frame;posterKey=key;
      }catch(error){console.error(`Could not create opening-frame thumbnail for ${media.id}:`,String(error?.message||error).slice(0,180));}
    }else if(media.content_type.startsWith('image/')){
      const extension=imageExtension(media.content_type),source=join(dir,`source.${extension}`),output=join(dir,`processed.${extension}`);
      await writeFile(source,bytes,{flag:'wx'});
      await reportProgress(job,'stripping_image_metadata');
      await stripImageMetadata(source,output,media.content_type);
      processed=await readFile(output);
      derivativeKey=`quarantine/processed/${media.id}.${extension}`;
      await storeQuarantinedObject(derivativeKey,processed,media.content_type,processed.byteLength);
    }
    await reportProgress(job,'moderating_media');
    stage=await stagePostMedia(sql,media,processed,posterBytes);
    await reportProgress(job,'finalizing_post');
    await finishProcessedPostMedia(sql,job,media,{derivativeKey,posterKey,videoProcessedAt,stage});
  }catch(error){
    if(derivativeKey?.endsWith('/master.m3u8')){
      let canDelete=false;
      try{const [saved]=await sql`select derivative_key,approved_key from media_assets where id=${media.id}`;canDelete=!saved||saved.derivative_key!==derivativeKey&&saved.approved_key!==derivativeKey;}catch{}
      if(canDelete)await deleteHlsObjects(approvedBucket(),derivativeKey).catch(()=>undefined);
    }
    // A failed database response can be ambiguous. Keep the serving copy if its key was recorded.
    if(stage?.key){
      const [saved]=await sql`select approved_key from media_assets where id=${media.id}`.catch(()=>[]);
      if(saved&&saved.approved_key!==stage.key)await stage.discard();
    }
    throw error;
  }finally{await rm(dir,{recursive:true,force:true});}
}
async function fail(job,error,posterRepair=false,metadataRepair=false){
  const code=String(error?.code||'processing_failed').replace(/[^a-z0-9_-]/gi,'_').slice(0,80),maintenance=posterRepair||metadataRepair,permanent=isPermanentVideoValidationError(code);
  await sql`with failed as (update job_outbox set state=case when ${permanent} or attempts>=5 then 'dead' else 'retry' end,available_at=now()+make_interval(secs=>least(3600,15*(2^least(attempts,8)))),locked_at=null,last_error_code=${code},updated_at=now() where id=${job.id} and state='running' and attempts=${job.attempts} returning aggregate_id,id,state), detector as (update detector_runs d set state='failed',result_code=${code},safe_summary='Upload processing failed; media remains held',completed_at=now() where not ${maintenance} and d.provider='upload_processor' and d.case_id in(select c.id from moderation_cases c join failed f on f.aggregate_id=c.media_id) returning d.id), media as (update media_assets m set state=case when (select state from failed)='dead' then 'failed' else 'processing' end,updated_at=now() where not ${maintenance} and m.id=${job.aggregate_id} and m.state in ('uploaded','processing') and exists(select 1 from failed) returning m.id), logged as (insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value) values (${posterRepair?'video_poster_generation_failed':metadataRepair?'published_image_metadata_cleanup_failed':'upload_processing_failed'},'media_asset',${job.aggregate_id}::text,${randomUUID()},${code},jsonb_build_object('worker',${workerId}::text,'attempt',${job.attempts}::integer,'posterRepair',${posterRepair}::boolean,'metadataRepair',${metadataRepair}::boolean)) returning id) select 1`;
}
const once=process.argv.includes('--once');
if(!process.env.DATABASE_URL||!process.env.R2_ENDPOINT_URL)throw new Error('DATABASE_URL and R2 configuration are required for the media worker');
console.log(`Rebur media worker ${workerId} starting`);
const removedTempDirectories=await cleanupAbandonedWorkerTempDirectories();
if(removedTempDirectories)console.log(`Removed ${removedTempDirectories} abandoned media worker temp director${removedTempDirectories===1?'y':'ies'}`);
await enqueueMissingVideoPosters();
// Started by the web service: it signals over IPC when there may be work.
// A separately deployed worker has no channel and must keep polling.
const idle=createIdleWaiter(),wakeable=typeof process.send==='function';
if(wakeable)process.on('message',message=>{if(message==='wake')idle.wake();});
do{
  idle.reset();
  const job=await claim();
      if(!job){if(once)break;if(wakeable)await idle.wait(await nextMediaJobDelay(sql));else await delay(Number(process.env.MEDIA_WORKER_IDLE_POLL_MS)||2000);continue;}
      const posterRepair=job.payload?.generatePoster===true;
      const metadataRepair=job.payload?.stripPublishedImageMetadata===true;
      const heartbeat=setInterval(()=>{void sql`update job_outbox set locked_at=now(),updated_at=now() where id=${job.id} and state='running' and attempts=${job.attempts}`.catch(error=>console.error('Media job heartbeat failed',job.id,error?.code||'database_error'));},60_000);
      heartbeat.unref();
      try{
        if(posterRepair)await generatePublishedVideoPoster(job);
        else if(metadataRepair)await processLegacyPublishedImage(job);
        else await processUpload(job);
      }catch(error){
        console.error('Media job failed',job.id,error?.code||'processing_failed',String(error?.message||'').slice(0,300));
        try{await fail(job,error,posterRepair,metadataRepair);}catch(failure){console.error('Could not record media job failure',job.id,failure?.code||'failure_recording_failed');}
      }finally{clearInterval(heartbeat);}
}while(!once);
