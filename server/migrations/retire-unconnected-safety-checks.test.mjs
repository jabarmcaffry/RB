import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {applyTestMigrations} from '../test-support/migrations.mjs';

test('legacy external safety rows are retired as optional failures, never passes',async t=>{
  const db=await PGlite.create();
  t.after(()=>db.close());
  let legacyCaseId;
  await applyTestMigrations(db,{beforeMigration:async name=>{
    if(name!=='043_retire_unconnected_safety_checks.sql')return;
    const cases=await db.query(`insert into moderation_cases(target_kind,target_id,source,reason_code,restricted,publication_state) values ('video',gen_random_uuid(),'restricted_intake','safety_signal',true,'held') returning id`);
    legacyCaseId=cases.rows[0].id;
    await db.query(`insert into detector_runs(case_id,provider,state,required,result_code) values ($1,'google_content_safety','passed',true,'clear'),($1,'csai_match','pending',true,'approval_pending')`,[legacyCaseId]);
  }});
  const rows=await db.query(`select provider,model_version,state,required,result_code,safe_summary from detector_runs where case_id=$1 order by model_version`,[legacyCaseId]);
  assert.equal(rows.rows.length,2);
  for(const row of rows.rows){
    assert.equal(row.provider,'retired_external_check');
    assert.equal(row.state,'failed');
    assert.equal(row.required,false);
    assert.match(row.result_code,/^retired_external_check:/);
    assert.match(row.safe_summary,/does not constitute a pass/i);
  }
  assert.deepEqual(rows.rows.map(row=>row.model_version).sort(),['csai_match','google_content_safety']);
  await assert.rejects(db.query(`update detector_runs set provider='csai_match' where case_id=$1`,[legacyCaseId]),/detector_runs_provider_check/);
});
