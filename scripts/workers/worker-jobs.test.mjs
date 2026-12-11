import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {applyTestMigrations} from '../../server/test-support/migrations.mjs';
import {claimNextMediaJob,expireExhaustedMediaJobs} from './worker-jobs.mjs';

async function setup(t){
  const db=await PGlite.create();
  t.after(()=>db.close());
  await applyTestMigrations(db);
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  const author=randomUUID();
  await sql`insert into user_accounts(beta_access,id,username,email,email_verified_at) values ('approved',${author},'worker-test','worker-test@rebur.test',now())`;
  return {sql,author};
}

async function addVideo(sql,author,{attempts,ageMinutes=20}={}){
  const mediaId=randomUUID(),caseId=randomUUID(),jobId=randomUUID();
  await sql`insert into media_assets(id,account_id,quarantine_key,content_type,state,purpose,byte_size) values (${mediaId},${author},${mediaId},'video/mp4','processing','post',1048576)`;
  await sql`insert into moderation_cases(id,target_kind,target_id,media_id,account_id,source,reason_code) values (${caseId},'video',${mediaId},${mediaId},${author},'upload','awaiting_safety_checks')`;
  await sql`insert into detector_runs(case_id,provider,state,required,result_code) values (${caseId},'upload_processor','pending',true,'queued')`;
  await sql`insert into job_outbox(id,job_type,aggregate_id,idempotency_key,state,attempts,locked_at,payload) values (${jobId},'process_upload',${mediaId},${jobId},'running',${attempts},now()-make_interval(mins=>${ageMinutes}),jsonb_build_object('progressStage','transcoding_hls'))`;
  return {mediaId,caseId,jobId};
}

test('exhausted stale media jobs are failed once and attached posts become retryable',async t=>{
  const {sql,author}=await setup(t);
  const {mediaId,caseId,jobId}=await addVideo(sql,author,{attempts:15});
  const [result]=await expireExhaustedMediaJobs(sql);
  assert.equal(result.dead_count,1);
  assert.equal(result.failed_media_count,1);
  assert.equal(result.failed_detector_count,1);
  assert.equal(result.logged_count,1);
  assert.deepEqual((await sql`select state,last_error_code,locked_at from job_outbox where id=${jobId}`).map(row=>({state:row.state,last_error_code:row.last_error_code,locked_at:row.locked_at})),[{state:'dead',last_error_code:'worker_lease_expired',locked_at:null}]);
  assert.equal((await sql`select state from media_assets where id=${mediaId}`)[0].state,'failed');
  assert.deepEqual((await sql`select state,result_code from detector_runs where case_id=${caseId} and provider='upload_processor'`).map(row=>({state:row.state,result_code:row.result_code})),[{state:'failed',result_code:'worker_lease_expired'}]);
  assert.equal((await sql`select event_type from audit_events where entity_id=${mediaId}`)[0].event_type,'upload_worker_lease_expired');
  const repeated=await expireExhaustedMediaJobs(sql);
  assert.equal(repeated[0].dead_count,0,'a dead job is not reaped or audited repeatedly');
});

test('a fresh lock is not expired even when the job has exceeded the attempt ceiling',async t=>{
  const {sql,author}=await setup(t);
  const {jobId}=await addVideo(sql,author,{attempts:15,ageMinutes:1});
  const [result]=await expireExhaustedMediaJobs(sql);
  assert.equal(result.dead_count,0,'a healthy worker heartbeat protects the active attempt');
  assert.equal(await claimNextMediaJob(sql),undefined,'a fresh running job is not claimed a second time');
  const [stored]=await sql`select state,attempts from job_outbox where id=${jobId}`;
  assert.deepEqual(stored,{state:'running',attempts:15});
});

test('a stale media job below the lease-attempt ceiling can be reclaimed with a fresh lock',async t=>{
  const {sql,author}=await setup(t);
  const {mediaId,jobId}=await addVideo(sql,author,{attempts:4});
  const job=await claimNextMediaJob(sql);
  assert.equal(job.id,jobId);
  assert.equal(job.aggregate_id,mediaId);
  assert.equal(job.attempts,5);
  assert.equal(job.payload.progressStage,'claimed');
  const [stored]=await sql`select state,attempts,locked_at from job_outbox where id=${jobId}`;
  assert.equal(stored.state,'running');
  assert.equal(stored.attempts,5);
  assert.ok(stored.locked_at);
});
