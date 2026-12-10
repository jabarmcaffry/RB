import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {database} from '../../infrastructure/database.mjs';
import {approvedBucket,deleteObject,readApprovedObject,storeApprovedObject} from '../../infrastructure/object-storage.mjs';
import {stripImageMetadata} from './fast-start.ts';

const version='image-metadata-stripped-v1';
const extension=type=>({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif'})[type]||null;
async function done(sql,job){
  await sql`update job_outbox set state='done',locked_at=null,last_error_code=null,updated_at=now() where id=${job.id} and attempts=${job.attempts} and state='running'`;
}

export async function processLegacyPublishedImage(job,dependencies={}){
  const sql=dependencies.sql||database(),read=dependencies.readApprovedObject||readApprovedObject;
  const store=dependencies.storeApprovedObject||storeApprovedObject,remove=dependencies.deleteApprovedObject||((key)=>deleteObject((dependencies.approvedBucket||approvedBucket)(),key));
  const strip=dependencies.stripImageMetadata||stripImageMetadata,sourceKey=job.payload?.sourceKey;
  const [media]=await sql`select m.id,m.approved_key,m.content_type,m.processing_version,m.state from media_assets m
    where m.id=${job.aggregate_id} and m.state in ('processing','published') and m.content_type like 'image/%' and m.approved_key is not null
      and not exists(select 1 from moderation_cases c where c.restricted and (c.media_id=m.id or c.target_id=m.id or (c.target_kind='post' and c.target_id in(select post_id from public_post_media where media_id=m.id))))`;
  if(!media){await done(sql,job);return {processed:false,reason:'not_eligible'};}
  if(media.processing_version===version){
    if(sourceKey&&sourceKey!==media.approved_key)await remove(sourceKey);
    await done(sql,job);
    return {processed:false,reason:'already_clean'};
  }
  if(media.state!=='processing'){await done(sql,job);return {processed:false,reason:'not_eligible'};}
  const ext=extension(media.content_type);
  if(!ext)throw Object.assign(new Error('Unsupported image type in legacy metadata cleanup'),{code:'unsupported_image_type'});
  const directory=await mkdtemp(join(tmpdir(),'rebur-image-cleanup-'));
  const input=join(directory,`source.${ext}`),output=join(directory,`cleaned.${ext}`),key=`approved/${media.id}/metadata-stripped/${randomUUID()}.${ext}`;
  let stored=false,swapped=false;
  try{
    const object=await read(media.approved_key),bytes=await object.Body.transformToByteArray();
    await writeFile(input,bytes,{flag:'wx'});
    await strip(input,output,media.content_type);
    const cleaned=await readFile(output);
    if(!cleaned.byteLength)throw new Error('Metadata-stripped image is empty');
    await store(key,cleaned,media.content_type,cleaned.byteLength);stored=true;
    const changed=await sql`with changed as (
      update media_assets set approved_key=${key},processing_version=${version},state='published',updated_at=now()
      where id=${media.id} and state='processing' and approved_key=${media.approved_key} and processing_version is distinct from ${version}
        and not exists(select 1 from moderation_cases c where c.restricted and (c.media_id=media_assets.id or c.target_id=media_assets.id or (c.target_kind='post' and c.target_id in(select post_id from public_post_media where media_id=media_assets.id))))
      returning id
    ), logged as (
      insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value)
      select 'published_image_metadata_stripped','media_asset',id::text,${randomUUID()},'Re-encoded approved image without inherited metadata',jsonb_build_object('processingVersion',${version}::text) from changed returning id
    ) select changed.id from changed join logged on true`;
    if(!changed.length){await remove(key);stored=false;await done(sql,job);return {processed:false,reason:'changed_during_processing'};}
    swapped=true;
    await remove(media.approved_key);
    if(sourceKey&&sourceKey!==media.approved_key)await remove(sourceKey);
    await done(sql,job);
    return {processed:true,key};
  }catch(error){
    if(stored&&!swapped)await remove(key).catch(()=>undefined);
    throw error;
  }finally{await rm(directory,{recursive:true,force:true});}
}
