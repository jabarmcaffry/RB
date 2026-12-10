import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {applyTestMigrations} from '../../test-support/migrations.mjs';
import {processLegacyPublishedImage} from './legacy-image-cleanup.mjs';

test('migration hides and queues eligible legacy images but leaves restricted images untouched',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  const account=randomUUID(),eligible=randomUUID(),restricted=randomUUID();
  await applyTestMigrations(db,{beforeMigration:async(name,database)=>{
    if(name!=='042_strip_legacy_image_metadata.sql')return;
    await database.query(`insert into user_accounts(beta_access,id,username,display_name,email,terms_accepted_at,terms_version)
      values ('approved',$1,'legacyqueue','Legacy Queue','legacy-queue@example.test',now(),'test')`,[account]);
    await database.query(`insert into media_assets(id,account_id,quarantine_key,approved_key,content_type,byte_size,state,purpose,processing_version)
      values ($1,$3,'quarantine/eligible','approved/eligible.png','image/png',4,'published','post','image-upload-verified-v1'),
             ($2,$3,'quarantine/restricted','approved/restricted.png','image/png',4,'published','post','image-upload-verified-v1')`,[eligible,restricted,account]);
    await database.query(`insert into moderation_cases(target_kind,target_id,account_id,media_id,source,reason_code,restricted)
      values ('image',$1,$2,$1,'safety_signal','restricted_hold',true)`,[restricted,account]);
  }});
  const states=await db.query('select id,state from media_assets order by id');
  assert.equal(states.rows.find(row=>row.id===eligible).state,'processing');
  assert.equal(states.rows.find(row=>row.id===restricted).state,'published');
  const jobs=await db.query("select aggregate_id,payload->>'sourceKey' source_key from job_outbox where idempotency_key like 'strip-published-image-metadata-v1:%'");
  assert.deepEqual(jobs.rows,[{aggregate_id:eligible,source_key:'approved/eligible.png'}]);
});

test('legacy public images are swapped only after re-encoding and restricted images are untouched',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  await applyTestMigrations(db);
  const account=randomUUID(),post=randomUUID(),mediaId=randomUUID(),restrictedMediaId=randomUUID(),restrictedPost=randomUUID();
  await db.query(`insert into user_accounts(beta_access,id,username,display_name,email,terms_accepted_at,terms_version)
    values ('approved',$1,'imagecleanup','Image Cleanup','image-cleanup@example.test',now(),'test')`,[account]);
  await db.query(`insert into public_posts(id,account_id,body,publication_state,published_at)
    values ($1,$2,'Published image post','published',now()),($3,$2,'Restricted image post','published',now())`,[post,account,restrictedPost]);
  const originalKey=`approved/${mediaId}/legacy.png`,restrictedKey=`approved/${restrictedMediaId}/restricted.png`;
  await db.query(`insert into media_assets(id,account_id,quarantine_key,approved_key,content_type,byte_size,state,purpose,processing_version)
    values ($1,$2,$3,$4,'image/png',4,'processing','post','image-upload-verified-v1'),
           ($5,$2,$6,$7,'image/png',4,'published','post','image-upload-verified-v1')`,
    [mediaId,account,`quarantine/${mediaId}`,originalKey,restrictedMediaId,`quarantine/${restrictedMediaId}`,restrictedKey]);
  await db.query(`insert into public_post_media(post_id,media_id,position,display_name)
    values ($1,$2,0,'legacy.png'),($3,$4,0,'restricted.png')`,[post,mediaId,restrictedPost,restrictedMediaId]);
  await db.query(`insert into moderation_cases(target_kind,target_id,account_id,media_id,source,reason_code,restricted)
    values ('image',$1,$2,$1,'safety_signal','restricted_hold',true)`,[restrictedMediaId,account]);
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  const [job]=(await db.query(`insert into job_outbox(job_type,aggregate_id,idempotency_key,payload,state,attempts,locked_at)
    values ('process_upload',$1,'metadata-cleanup-test',jsonb_build_object('stripPublishedImageMetadata',true,'sourceKey',$2::text),'running',1,now())
    returning id,aggregate_id,attempts,payload`,[mediaId,originalKey])).rows;
  const stored=[],deleted=[];let failFirstDelete=true;
  const dependencies={
    sql,
    readApprovedObject:async key=>({Body:{transformToByteArray:async()=>Buffer.from('original bytes for '+key)}}),
    storeApprovedObject:async(key,bytes)=>stored.push({key,bytes:Buffer.from(bytes)}),
    deleteApprovedObject:async key=>{if(key===originalKey&&failFirstDelete){failFirstDelete=false;throw new Error('temporary delete failure');}deleted.push(key);},
    stripImageMetadata:async(_input,output)=>writeFile(output,Buffer.from('cleaned metadata-free image')),
  };
  await assert.rejects(processLegacyPublishedImage(job,dependencies),/temporary delete failure/);
  const swapped=(await db.query('select approved_key,processing_version from media_assets where id=$1',[mediaId])).rows[0];
  assert.notEqual(swapped.approved_key,originalKey);
  assert.equal(swapped.processing_version,'image-metadata-stripped-v1');
  assert.equal((await db.query('select state from media_assets where id=$1',[mediaId])).rows[0].state,'published');
  assert.equal(stored[0].bytes.toString(),'cleaned metadata-free image');
  assert.equal(deleted.includes(swapped.approved_key),false,'a retry must never delete the new serving object');

  const retried=await processLegacyPublishedImage(job,dependencies);
  assert.equal(retried.reason,'already_clean');
  assert.ok(deleted.includes(originalKey));
  assert.equal((await db.query('select state from job_outbox where id=$1',[job.id])).rows[0].state,'done');

  const restrictedJobKey=`approved/${restrictedMediaId}/restricted.png`;
  const [restrictedJob]=(await db.query(`insert into job_outbox(job_type,aggregate_id,idempotency_key,payload,state,attempts,locked_at)
    values ('process_upload',$1,'restricted-metadata-cleanup-test',jsonb_build_object('stripPublishedImageMetadata',true,'sourceKey',$2::text),'running',1,now())
    returning id,aggregate_id,attempts,payload`,[restrictedMediaId,restrictedJobKey])).rows;
  const restrictedResult=await processLegacyPublishedImage(restrictedJob,dependencies);
  assert.equal(restrictedResult.reason,'not_eligible');
  assert.equal((await db.query('select approved_key,processing_version from media_assets where id=$1',[restrictedMediaId])).rows[0].approved_key,restrictedKey);
  assert.equal(deleted.includes(restrictedKey),false);
  assert.equal((await db.query('select state from job_outbox where id=$1',[restrictedJob.id])).rows[0].state,'done');
});
