import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {applyTestMigrations} from '../../test-support/migrations.mjs';
import {neonConfig} from '@neondatabase/serverless';
import {handleAdminApi} from '../../http/admin-api.mjs';
import {stagePostMedia,finishProcessedPostMedia} from './pending-post-media.mjs';
import {readPublicMedia,readPublicMediaThumbnail} from '../../http/public-api/media-read.mjs';
import {retryPublicPostMedia} from '../../http/public-api/media.mjs';
import {createPublicPost,listPublicPosts,deletePublicPost} from '../../http/public-api/posts.mjs';
import {postIndexingDirective} from '../seo/indexing.mjs';
import {expireExhaustedMediaJobs} from '../../../scripts/workers/worker-jobs.mjs';

test('cleared images and HLS videos can be public while whole-post moderation remains queued',async t=>{
  const db=await PGlite.create();
  t.after(()=>db.close());
  await applyTestMigrations(db);
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  const adminOrigin='https://admin.rebur.test',token='test-moderator-session';
  const env={ADMIN_ORIGIN:adminOrigin,DATABASE_URL:'postgres://test:test@rebur.test/rebur',POST_MEDIA_BEFORE_REVIEW:'true'};
  const priorEnv=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  Object.assign(process.env,env);
  const priorFetch=neonConfig.fetchFunction;
  t.after(()=>{
    neonConfig.fetchFunction=priorFetch;
    for(const [key,value] of Object.entries(priorEnv)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
  });
  neonConfig.fetchFunction=async(_url,{body})=>{
    const {query,params}=JSON.parse(body);
    const {fields,rows}=await db.query(query,params,{
      rowMode:'array',serializers:{16:String,17:String,114:String,3802:String},
      parsers:{1009:String,1184:String,114:String,3802:String},
    });
    return Response.json({fields,rows:rows.map(row=>row.map(value=>value===null?null:String(value)))});
  };
  await sql`insert into admin_principals(subject,email) values ('reviewer','reviewer@rebur.test')`;
  await sql`insert into admin_role_grants(subject,role,granted_by) values ('reviewer','admin','test')`;
  await sql`insert into admin_sessions(token_hash,subject,expires_at) values (${createHash('sha256').update(token).digest()},'reviewer',now()+interval '1 hour')`;
  const author=randomUUID();
  await sql`insert into user_accounts(beta_access,id,username,email,email_verified_at) values ('approved',${author},'author','author@rebur.test',now())`;

  const objects=new Map(),moderationCalls=[];
  const approved={provider:'openai',model:'test',flagged:false,scores:{},categories:{}};
  const remove=async key=>objects.delete(key);
  const sign=async key=>{
    assert.ok(objects.has(key),'only the staged copy can be served');
    return `https://media.rebur.test/${key}`;
  };
  const complete=async(contentType,{purpose='post',result=approved,preRestricted=false}={})=>{
    const id=randomUUID(),caseId=randomUUID(),jobId=randomUUID(),video=contentType.startsWith('video/');
    const media={id,content_type:contentType,purpose};
    await sql`insert into media_assets(id,account_id,quarantine_key,content_type,state,purpose) values (${id},${author},${id},${contentType},'processing',${purpose})`;
    await sql`insert into moderation_cases(id,target_kind,target_id,media_id,account_id,source,reason_code)
      values (${caseId},${video?'video':'image'},${id},${id},${author},'upload','awaiting_safety_checks')`;
    if(preRestricted)await sql`insert into moderation_cases(target_kind,target_id,media_id,account_id,source,reason_code,restricted)
      values ('image',${id},${id},${author},'restricted_test','safety_signal',true)`;
    if(preRestricted)await sql`insert into restricted_case_metadata(case_id,workflow,preservation_state)
      select id,'provider_signal_assessment','pending' from moderation_cases where media_id=${id} and restricted`;
    for(const provider of ['upload_processor','openai']){
      const notApplicable=video&&provider==='openai';
      await sql`insert into detector_runs(case_id,provider,state,required,result_code) values (${caseId},${provider},${notApplicable?'not_applicable':'pending'},${!notApplicable},${notApplicable?'video_not_supported':'awaiting_precheck'})`;
    }
    await sql`insert into job_outbox(id,job_type,aggregate_id,idempotency_key,state,attempts) values (${jobId},'process_upload',${id},${jobId},'running',1)`;
    if(video)objects.set(`approved/${id}/stream/master.m3u8`,{bytes:Buffer.from('test HLS master'),contentType:'application/vnd.apple.mpegurl'});
    const stage=await stagePostMedia(sql,media,Buffer.from('test media bytes'),video?Buffer.from('test poster bytes'):null,{
      store:async(key,bytes,contentType)=>objects.set(key,{bytes,contentType}),
      remove,sign,moderate:async input=>{
        moderationCalls.push(input);
        if(result instanceof Error)throw result;
        return result;
      },
    });
    await finishProcessedPostMedia(sql,{id:jobId,attempts:1},media,{
      derivativeKey:video?`approved/${id}/stream/master.m3u8`:null,posterKey:video?`quarantine/posters/${id}.jpg`:null,
      videoProcessedAt:video?new Date().toISOString():null,stage,
    });
    return {id,caseId,key:stage?.key,posterKey:stage?.posterKey,kind:video?'video':'image'};
  };
  const mediaRequest=new Request('https://rebur.test/api/media');
  const read=media=>readPublicMedia(mediaRequest,media.id,{sql,session:async()=>null,sign});
  const thumbnail=media=>readPublicMediaThumbnail(mediaRequest,media.id,{sql,session:async()=>null,sign});
  const create=async(media,text='',textCheck=approved,id=randomUUID())=>createPublicPost(new Request('https://rebur.test/api/posts',{
    method:'POST',body:JSON.stringify({id,text,attachments:media.map(({id,kind},position)=>({id,kind,position,name:`Attachment ${position+1}`}))}),
  }),{sql,session:async()=>({id:author,display_name:'Author'}),rateLimit:async()=>{},notify:async()=>{},moderate:async()=>{if(textCheck instanceof Error)throw textCheck;return textCheck;}});
  const admin=async(path,body)=>{
    const url=new URL('/api/admin/'+path,adminOrigin);
    return handleAdminApi(new Request(url,{
      headers:{cookie:`rebur_admin_session=${token}`,origin:adminOrigin},
      ...(body?{method:'POST',body:JSON.stringify(body)}:{}),
    }),url,{readQuarantinedObject:async()=>({Body:{transformToByteArray:async()=>Buffer.from('reviewed media')}}),storeApprovedObject:async(key,bytes,contentType)=>objects.set(key,{bytes,contentType}),removeMediaCopies:async(...keys)=>{for(const key of keys)await remove(key);}});
  };
  const photo=await complete('image/png'),video=await complete('video/webm');
  assert.equal((await (await admin('cases')).json()).cases.length,0,'unposted uploads are not separate review items');
  const failedUpload=await complete('video/mp4');
  await sql`update media_assets set state='failed' where id=${failedUpload.id}`;
  await sql`update detector_runs set state='failed',result_code='ffmpeg_failed',safe_summary='Upload processing failed; media remains held' where case_id=${failedUpload.caseId} and provider='upload_processor'`;
  const failedCases=(await (await admin('cases')).json()).cases;
  assert.equal(failedCases.length,0,'an unattached failed upload is not a moderation review item');
  const cleanupResponse=await admin('cleanup-inventory?username=author');
  assert.equal(cleanupResponse.status,200,await cleanupResponse.clone().text());
  const orphanedUploads=(await cleanupResponse.json()).orphanedUploads;
  assert.ok(orphanedUploads.some(item=>item.id===failedUpload.id),'an unattached failed upload appears in Content Cleanup');
  assert.equal((await read(photo)).status,404,'an unattached serving copy stays private');
  assert.equal(moderationCalls.length,1);
  assert.equal(video.key,`approved/${video.id}/stream/master.m3u8`,'a processed video has an approved HLS master before human review');
  assert.deepEqual((await sql`select state,required,result_code from detector_runs where case_id=${video.caseId} and provider='openai'`).map(({state,required,result_code})=>({state,required,result_code})),[{state:'not_applicable',required:false,result_code:'video_not_supported'}]);
  const response=await create([photo,video],'A post with ordered media');
  assert.equal(response.status,201);
  const post=(await response.json()).post;
  const publicResult=await listPublicPosts(new Request(`https://rebur.test/api/posts?post=${post.id}`),{sql,session:async()=>null});
  assert.equal((await publicResult.json()).posts.length,1,'a cleared post is publicly visible while its whole-post review remains open');
  assert.equal((await read(photo)).status,302);
  assert.equal((await thumbnail(video)).status,302);
  const queue=(await (await admin('cases')).json()).cases.filter(item=>item.post_id===post.id);
  assert.equal(queue.length,1,'text and every attachment are one review item');
  assert.equal(queue[0].linked_cases.length,3);
  assert.ok(queue.every(item=>item.status==='pending'&&item.post_publication_state==='published'));
  const overview=(await (await admin('overview')).json()).metrics;
  assert.equal(overview.pending_cases,1,'the overview counts the whole post once');
  assert.equal(overview.flagged_media,1,'mixed media belongs to one post');

  const atomicPhoto=await complete('image/png');
  const atomicResponse=await create([atomicPhoto,failedUpload],'One post with every chosen attachment');
  assert.equal(atomicResponse.status,202,await atomicResponse.clone().text());
  const atomicPost=(await atomicResponse.json()).post;
  assert.equal(atomicPost.status,'held','one failed attachment keeps the complete post unpublished');
  const atomicLinks=await sql`select media_id from public_post_media where post_id=${atomicPost.id} order by media_id`;
  assert.deepEqual(atomicLinks.map(row=>row.media_id).sort(),[atomicPhoto.id,failedUpload.id].sort(),'all attachment links are committed together');
  assert.equal((await sql`select publication_state from public_posts where id=${atomicPost.id}`)[0].publication_state,'held');
  assert.equal((await (await listPublicPosts(new Request(`https://rebur.test/api/posts?post=${atomicPost.id}`),{sql,session:async()=>null})).json()).posts.length,0,'no ready subset of the post is published');
  assert.equal((await (await listPublicPosts(new Request(`https://rebur.test/api/posts?post=${atomicPost.id}`),{sql,session:async()=>({id:author})})).json()).posts.some(item=>item.id===atomicPost.id),true,'the author can reload the held post detail privately');
  assert.equal((await (await admin('cases')).json()).cases.some(item=>item.post_id===atomicPost.id),true,'admin review sees the whole attached post');
  const failedApproval=await admin(`posts/${atomicPost.id}/review`,{action:'approve',noNudityConfirmed:true});
  assert.equal(failedApproval.status,409);
  assert.match(await failedApproval.text(),new RegExp(`${failedUpload.id} \\(failed\\)`),'the approval response identifies the failed attachment and why it cannot be approved');

  const ownProfile=(await (await listPublicPosts(new Request(`https://rebur.test/api/posts?author=${author}`),{sql,session:async()=>({id:author})})).json()).posts;
  const ownPending=ownProfile.find(item=>item.id===atomicPost.id);
  assert.equal(ownPending?.publication_state,'held','the author can reload and still see the held post');
  assert.deepEqual(ownPending?.attachments.map(item=>({id:item.id,state:item.state})),[{id:atomicPhoto.id,state:'published'},{id:failedUpload.id,state:'failed'}],'the author sees the state of every attachment on the atomic post');
  const originalCaseCount=(await sql`select count(*)::int count from moderation_cases where target_id=${atomicPost.id} or media_id=${failedUpload.id}`)[0].count;
  const retryRequest=()=>retryPublicPostMedia(new Request(`https://rebur.test/api/posts/${atomicPost.id}/retry-media`,{method:'POST'}),atomicPost.id,{sql,session:async()=>({id:author}),rateLimit:async()=>{}});
  const processingRetry=await retryRequest();
  assert.equal(processingRetry.status,202,await processingRetry.clone().text());
  assert.equal((await sql`select state from media_assets where id=${failedUpload.id}`)[0].state,'uploaded','retry resets the same failed media asset for the worker');
  assert.deepEqual((await sql`select state,attempts from job_outbox where aggregate_id=${failedUpload.id} and job_type='process_upload' order by created_at desc limit 1`).map(row=>({state:row.state,attempts:row.attempts})),[{state:'queued',attempts:0}],'retry requeues the existing job rather than creating a second job');
  assert.equal((await sql`select count(*)::int count from moderation_cases where target_id=${atomicPost.id} or media_id=${failedUpload.id}`)[0].count,originalCaseCount,'processing retry does not create another moderation request');
  assert.equal((await retryRequest()).status,202,'repeated retry clicks while processing are safe and idempotent');
  assert.equal((await sql`select count(*)::int count from job_outbox where aggregate_id=${failedUpload.id} and job_type='process_upload'`).map(row=>row.count)[0],1,'repeated retry does not duplicate the worker job');

  await sql`update media_assets set state='processing' where id=${failedUpload.id}`;
  await sql`update job_outbox set state='running',attempts=3,locked_at=now()-interval '20 minutes',last_error_code='ffmpeg_failed',payload=jsonb_build_object('progressStage','transcoding_hls','progressAt',now()-interval '20 minutes') where aggregate_id=${failedUpload.id} and job_type='process_upload'`;
  const staleProfile=(await (await listPublicPosts(new Request(`https://rebur.test/api/posts?author=${author}`),{sql,session:async()=>({id:author})})).json()).posts;
  const staleAttachment=staleProfile.find(item=>item.id===atomicPost.id)?.attachments.find(item=>item.id===failedUpload.id);
  assert.equal(staleAttachment?.state,'failed','a running job without a heartbeat is presented to its author as failed rather than processing forever');
  assert.equal(staleAttachment?.processingJobState,'dead','the stale job exposes the retry state to the author');
  assert.equal(staleAttachment?.processingError,'ffmpeg_failed','the stale-job view preserves the most recent sanitized processing error');
  const healthResponse=await admin('health');
  assert.equal(healthResponse.status,200,await healthResponse.clone().text());
  const healthJobs=(await healthResponse.json()).activeJobs;
  const videoJobId=(await sql`select id from job_outbox where aggregate_id=${failedUpload.id} and job_type='process_upload'`)[0].id;
  const videoJob=healthJobs.find(row=>row.id===videoJobId);
  assert.equal(videoJob?.aggregate_id,failedUpload.id,'System Health includes the active video media ID');
  assert.equal(videoJob?.media_type,'video/mp4','System Health identifies the active job media type');
  assert.equal(videoJob?.progress_stage,'transcoding_hls','System Health displays the worker processing stage');
  assert.equal(videoJob?.last_error_code,'ffmpeg_failed','System Health shows the last sanitized error even after the job is claimed again');
  assert.equal(videoJob?.stale_lock,true,'System Health marks a job without a worker heartbeat as stale');
  assert.ok(Number(videoJob?.lock_age_seconds)>=1200,'System Health shows the time since the last worker heartbeat');
  assert.equal((await retryRequest()).status,202,'the author can reclaim a stale running job without uploading the media again');
  assert.deepEqual((await sql`select state,attempts from job_outbox where aggregate_id=${failedUpload.id} and job_type='process_upload'`).map(row=>({state:row.state,attempts:row.attempts})),[{state:'queued',attempts:0}],'stale retry resets the existing job and clears its expired lock');
  assert.equal((await sql`select count(*)::int count from moderation_cases where target_id=${atomicPost.id} or media_id=${failedUpload.id}`)[0].count,originalCaseCount,'stale-job recovery reuses the original moderation cases');

  await sql`update media_assets set state='processing' where id=${failedUpload.id}`;
  await sql`update job_outbox set state='running',attempts=15,locked_at=now()-interval '20 minutes',payload=jsonb_build_object('progressStage','transcoding_hls','progressAt',now()-interval '20 minutes') where aggregate_id=${failedUpload.id} and job_type='process_upload'`;
  const exhausted=await expireExhaustedMediaJobs(sql);
  assert.equal(exhausted[0].dead_count,1,'an exhausted stale lease is marked dead instead of reclaimed forever');
  assert.equal((await sql`select state from media_assets where id=${failedUpload.id}`)[0].state,'failed','exhausted processing remains visible as failed for the author');
  assert.equal((await sql`select state,result_code from detector_runs where case_id=${failedUpload.caseId} and provider='upload_processor'`).map(row=>`${row.state}:${row.result_code}`).join(','),'failed:worker_lease_expired','the upload check records the bounded-retry failure');
  assert.equal((await retryRequest()).status,202,'the author can retry the same post after exhausted stale processing');
  assert.deepEqual((await sql`select state,attempts from job_outbox where aggregate_id=${failedUpload.id} and job_type='process_upload'`).map(row=>({state:row.state,attempts:row.attempts})),[{state:'queued',attempts:0}],'author retry requeues the existing exhausted job');
  assert.equal((await sql`select count(*)::int count from moderation_cases where target_id=${atomicPost.id} or media_id=${failedUpload.id}`)[0].count,originalCaseCount,'retry after exhaustion does not create a duplicate moderation request');

  const delayedId=randomUUID(),delayedCase=randomUUID(),delayedJob=randomUUID();
  await sql`insert into media_assets(id,account_id,quarantine_key,content_type,state,purpose) values (${delayedId},${author},${delayedId},'video/mp4','processing','post')`;
  await sql`insert into moderation_cases(id,target_kind,target_id,media_id,account_id,source,reason_code) values (${delayedCase},'video',${delayedId},${delayedId},${author},'upload','awaiting_safety_checks')`;
  await sql`insert into detector_runs(case_id,provider,state,required,result_code) values (${delayedCase},'upload_processor','pending',true,'queued'),(${delayedCase},'openai','not_applicable',false,'video_not_supported')`;
  await sql`insert into job_outbox(id,job_type,aggregate_id,idempotency_key,state,attempts) values (${delayedJob},'process_upload',${delayedId},${delayedJob},'running',1)`;
  const delayed={id:delayedId,kind:'video'};
  const delayedResponse=await create([delayed],'A video still finishing HLS processing');
  const delayedPost=(await delayedResponse.json()).post;
  assert.equal(delayedPost.status,'held','the post waits until the complete media set is ready');
  objects.set(`approved/${delayedId}/stream/master.m3u8`,{bytes:Buffer.from('HLS master'),contentType:'application/vnd.apple.mpegurl'});
  const delayedMedia={id:delayedId,content_type:'video/mp4',purpose:'post'};
  const delayedStage=await stagePostMedia(sql,delayedMedia,Buffer.from('HLS master'),Buffer.from('poster'),{store:async(key,bytes,contentType)=>objects.set(key,{bytes,contentType}),remove,sign,moderate:async()=>approved});
  await finishProcessedPostMedia(sql,{id:delayedJob,attempts:1},delayedMedia,{derivativeKey:`approved/${delayedId}/stream/master.m3u8`,posterKey:null,videoProcessedAt:new Date().toISOString(),stage:delayedStage});
  const releaseState={post:await sql`select publication_state from public_posts where id=${delayedPost.id}`,media:await sql`select state,approved_key from media_assets where id=${delayedId}`,textChecks:await sql`select d.state from detector_runs d join moderation_cases c on c.id=d.case_id where c.target_kind='post' and c.target_id=${delayedPost.id}`,cases:await sql`select source,status,restricted,outcome from moderation_cases where media_id=${delayedId} or target_id=${delayedPost.id}`,links:await sql`select media_id from public_post_media where post_id=${delayedPost.id}`};
  assert.equal(releaseState.post[0]?.publication_state,'published','media completion releases only the now-ready complete post: '+JSON.stringify(releaseState));
  assert.equal((await read(delayed)).status,302);
  assert.equal((await sql`select status from moderation_cases where id=${delayedCase}`)[0].status,'pending','the video remains in the whole-post human review queue');
  const retry=await create([atomicPhoto,failedUpload],'One post with every chosen attachment',approved,atomicPost.id);
  assert.equal(retry.status,202);
  assert.equal((await sql`select count(*)::int count from public_post_media where post_id=${atomicPost.id}`)[0].count,2,'a retry reuses the original full attachment set');
  const deletedPending=await deletePublicPost(new Request(`https://rebur.test/api/posts/${atomicPost.id}`,{method:'DELETE'}),atomicPost.id,{sql,session:async()=>({id:author}),rateLimit:async()=>{},deleteObject:async(_bucket,key)=>remove(key),approvedBucket:()=> 'approved-bucket',quarantineBucket:()=> 'quarantine-bucket'});
  assert.equal(deletedPending.status,200,'the author can delete a held post');
  assert.equal((await sql`select count(*)::int count from public_posts where id=${atomicPost.id}`)[0].count,0,'deleting removes the post from future account loads');
  assert.equal((await sql`select count(*)::int count from public_post_media where post_id=${atomicPost.id}`)[0].count,0,'deleting detaches the entire atomic attachment set');
  assert.equal((await sql`select status,outcome,publication_state from moderation_cases where target_kind='post' and target_id=${atomicPost.id}`).map(row=>`${row.status}:${row.outcome}:${row.publication_state}`).join(','),'resolved:rejected:removed','deletion closes the whole-post review case');
  assert.equal(objects.has(atomicPhoto.key)||objects.has(failedUpload.key),false,'deleting cleans up the post attachment copies');

  const lateDerivative=`quarantine/processed/${failedUpload.id}.jpg`,canceledJob=(await sql`select id,attempts from job_outbox where aggregate_id=${failedUpload.id} and job_type='process_upload'`)[0];
  objects.set(lateDerivative,{bytes:Buffer.from('late worker output'),contentType:'image/jpeg'});
  await finishProcessedPostMedia(sql,canceledJob,{id:failedUpload.id,content_type:'image/jpeg'},{derivativeKey:lateDerivative,posterKey:null,videoProcessedAt:null,stage:null,removeObject:async(_bucket,key)=>remove(key),approvedBucketForCleanup:()=> 'approved-bucket',quarantineBucketForCleanup:()=> 'quarantine-bucket'});
  assert.equal(objects.has(lateDerivative),false,'a worker finishing after deletion removes its uncommitted derivative');

  assert.equal((await admin(`posts/${post.id}/review`,{action:'escalate',reason:'Check later'})).status,200);
  assert.equal((await read(photo)).status,404);
  const approval=await admin(`posts/${post.id}/review`,{action:'approve',noNudityConfirmed:true});
  assert.equal(approval.status,200,await approval.clone().text());
  assert.equal((await read(photo)).status,302);
  assert.equal((await thumbnail(video)).status,302);
  assert.ok(objects.has(photo.key)&&objects.has(video.key),'whole-post approval retains the serving image and HLS master');

  const recoveryMedia=await complete('image/png');
  const recoveryPost=(await (await create([recoveryMedia],'Held attachment case recovery')).json()).post;
  await sql`update media_assets set state='held' where id=${recoveryMedia.id}`;
  await sql`update moderation_cases set status='resolved',outcome='approved',publication_state='published',resolved_at=now() where id=${recoveryMedia.caseId}`;
  const recoveredApproval=await admin(`posts/${recoveryPost.id}/review`,{action:'approve',noNudityConfirmed:true});
  assert.equal(recoveredApproval.status,200,await recoveredApproval.clone().text());
  assert.equal((await sql`select status,outcome from moderation_cases where id=${recoveryMedia.caseId}`).map(row=>`${row.status}:${row.outcome}`).join(','),'resolved:approved','a previously resolved audit record is preserved');
  assert.equal((await sql`select count(*)::int count from moderation_cases where media_id=${recoveryMedia.id} and status='resolved' and outcome='approved'`)[0].count,1,'the original attachment case is resolved again as part of the whole-post decision');
  assert.equal((await sql`select count(*)::int count from audit_events where event_type='moderation_attachment_case_reopened' and entity_type='moderation_case' and entity_id in(select id::text from moderation_cases where media_id=${recoveryMedia.id})`)[0].count,1,'reopening is recorded in the audit log');

  const unreviewed=await complete('video/mp4');
  const unreviewedPost=(await (await create([unreviewed])).json()).post;
  assert.equal(unreviewedPost.status,'published');
  const rejection=await admin(`posts/${unreviewedPost.id}/review`,{action:'reject',reason:'Remove from the feed'});
  assert.equal(rejection.status,200,await rejection.clone().text());
  assert.equal((await read(unreviewed)).status,404);
  assert.equal((await thumbnail(unreviewed)).status,404);
  assert.equal(objects.has(unreviewed.key),false);
  assert.equal(objects.has(unreviewed.posterKey),false);

  const individual=await complete('image/png');
  const individualPost=(await (await create([individual])).json()).post;
  assert.equal(individualPost.status,'published');
  const rejectAttachment=await admin(`cases/${individual.caseId}/reject`,{reason:'Remove this attachment'});
  assert.equal(rejectAttachment.status,409,'an individual post attachment cannot be reviewed separately');
  assert.equal((await read(individual)).status,302,'rejecting a separate attachment action changes nothing');
  assert.equal((await admin(`posts/${individualPost.id}/review`,{action:'reject',reason:'Remove this post'})).status,200);
  assert.equal((await read(individual)).status,404);
  assert.equal(objects.has(individual.key),false);
  assert.equal((await sql`select publication_state from public_posts where id=${individualPost.id}`)[0].publication_state,'removed');

  const blocked=await complete('image/png',{result:{...approved,flagged:true,categories:{'sexual/minors':true}}});
  const blockedPost=(await (await create([blocked])).json()).post;
  assert.equal(blockedPost.status,'held');
  assert.equal((await read(blocked)).status,404);
  assert.equal((await sql`select count(*)::int total from moderation_cases where media_id=${blocked.id} and restricted`)[0].total,1);

  const unavailable=await complete('image/png',{result:new Error('moderation unavailable')});
  const unavailablePost=(await (await create([unavailable],'A complete post',new Error('text check unavailable'))).json()).post;
  assert.equal(unavailablePost.status,'held','a provider outage holds content until human review');
  assert.equal((await read(unavailable)).status,404);
  assert.equal((await admin(`posts/${unavailablePost.id}/review`,{action:'approve',noNudityConfirmed:true})).status,200,'a moderator can approve the complete post after reviewing it');
  const textOnly=(await (await create([],'Text without media')).json()).post;
  const textQueue=(await (await admin('cases')).json()).cases.filter(item=>item.post_id===textOnly.id);
  assert.equal(textOnly.status,'published');
  assert.equal(textQueue.length,1,'text posts also remain in the whole-post review queue');
  assert.equal((await admin(`posts/${textOnly.id}/review`,{action:'start',reason:'Reviewing the complete post'})).status,200);
  assert.equal((await sql`select publication_state from public_posts where id=${textOnly.id}`)[0].publication_state,'published','starting review keeps the post public');
  assert.equal((await admin(`posts/${textOnly.id}/review`,{action:'approve'})).status,200);
  const sensitive=await complete('image/png',{result:{...approved,flagged:true,categories:{sexual:true}}});
  const sensitivePost=(await (await create([sensitive],'Reporting on a significant protest')).json()).post;
  assert.equal(sensitivePost.status,'held');
  assert.equal((await admin(`posts/${sensitivePost.id}/review`,{action:'approve',noNudityConfirmed:true})).status,409,'a normal approval cannot release sexually flagged media');
  assert.equal((await admin(`posts/${sensitivePost.id}/review`,{action:'approve',publicInterestConfirmed:true,reason:'Significant public-interest event'})).status,400,'exception needs an explicit adult, nonsexual, consent and legality attestation');
  const exception=await admin(`posts/${sensitivePost.id}/review`,{action:'approve',publicInterestConfirmed:true,nonsexualAdultsConfirmed:true,reason:'Nonsexual adult depiction documenting a significant protest'});
  assert.equal(exception.status,200,await exception.clone().text());
  const discover=async params=>(await (await listPublicPosts(new Request('https://rebur.test/api/posts?'+params),{sql,session:async()=>null})).json()).posts;
  assert.equal((await discover('post='+sensitivePost.id))[0].search_only,true);
  assert.ok((await discover('q=protest')).some(item=>item.id===sensitivePost.id));
  assert.ok(!(await discover('')).some(item=>item.id===sensitivePost.id),'public-interest exceptions cannot enter an unprompted feed');
  assert.equal(await postIndexingDirective('/@author/p/'+sensitivePost.shortId,sql),'noindex, nofollow, noimageindex');
  await assert.rejects(createPublicPost(new Request('https://rebur.test/api/posts',{method:'POST',body:JSON.stringify({quotedPost:sensitivePost.id})}),{sql,session:async()=>({id:author}),rateLimit:async()=>{}}),error=>error.status===404,'reposts cannot bypass the distribution restriction');
  await sql`update public_posts set body='Edited protest context',edited_at=now() where id=${sensitivePost.id}`;
  assert.equal((await discover('post='+sensitivePost.id)).length,0,'editing an exception restores its publication hold');
  await assert.rejects(sql`update public_posts set publication_state='published' where id=${sensitivePost.id}`);
  assert.equal((await admin(`posts/${blockedPost.id}/review`,{action:'approve',publicInterestConfirmed:true,nonsexualAdultsConfirmed:true,reason:'A claimed public interest cannot override child safety'})).status,403);
  const priorCalls=moderationCalls.length;
  const profilePhoto=await complete('image/png',{purpose:'profile_photo'});
  const preRestricted=await complete('image/png',{preRestricted:true});
  assert.equal(moderationCalls.length,priorCalls+1,'profile photos use the OpenAI image safety path');
  assert.deepEqual((await sql`select provider from detector_runs where case_id=${profilePhoto.caseId} order by provider`).map(row=>row.provider),['openai','upload_processor']);
  const restrictedPost=(await (await create([preRestricted])).json()).post;
  assert.equal(restrictedPost.status,'held');
  assert.equal((await sql`select count(*)::int count from detector_runs d join moderation_cases c on c.id=d.case_id where c.media_id=${preRestricted.id} and c.restricted`)[0].count,0,'restricted signals remain held without placeholder provider checks');
  assert.equal((await sql`select preservation_state from restricted_case_metadata m join moderation_cases c on c.id=m.case_id where c.media_id=${preRestricted.id} and c.restricted`)[0].preservation_state,'pending','restricted-case preservation workflow remains active');
  const restrictedCase=(await sql`select id,status,publication_state from moderation_cases where media_id=${preRestricted.id} and restricted`)[0];
  assert.equal((await admin(`cases/${restrictedCase.id}/approve`,{reason:'Generic approval attempt',noNudityConfirmed:true})).status,409,'generic case approval cannot process restricted cases');
  assert.equal((await admin(`posts/${restrictedPost.id}/review`,{action:'reject',reason:'Generic post rejection attempt'})).status,403,'whole-post actions cannot process restricted-case history');
  const unchanged=(await sql`select status,publication_state from moderation_cases where id=${restrictedCase.id}`)[0];
  assert.equal(unchanged.status,'pending');
  assert.equal(unchanged.publication_state,'held');
  const registration=await admin('child-safety/cases',{action:'register',targetKind:'media',targetId:profilePhoto.id,priority:'high',workflow:'manual_assessment',reasonCode:'safety_signal',reason:'Register for the manual restricted-case workflow'});
  assert.equal(registration.status,201,await registration.clone().text());
  const registered=(await registration.json()).case;
  assert.equal((await sql`select preservation_state from restricted_case_metadata where case_id=${registered.id}`)[0].preservation_state,'pending');
  assert.equal((await sql`select count(*)::int count from detector_runs where case_id=${registered.id}`)[0].count,0,'manual intake creates no unconnected provider checks');

  process.env.POST_MEDIA_BEFORE_REVIEW='false';
  const manual=await complete('video/mp4');
  const manualPost=(await (await create([manual])).json()).post;
  assert.equal(manualPost.status,'published','video public eligibility is independent of the non-video pre-review media policy');
  const manualApproval=await admin(`posts/${manualPost.id}/review`,{action:'approve',noNudityConfirmed:true});
  assert.equal(manualApproval.status,200,await manualApproval.clone().text(),'human approval must not require an unsupported video OpenAI check');
});
