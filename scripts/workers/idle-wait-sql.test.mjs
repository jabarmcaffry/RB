import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {applyTestMigrations} from '../../server/test-support/migrations.mjs';
import {nextMediaJobDelay,MAX_IDLE_MS} from './idle-wait.mjs';

test('the queue query runs on the real schema',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  await applyTestMigrations(db);
  await db.query('delete from job_outbox');
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+'$'+index+part),values)).rows;
  assert.equal(await nextMediaJobDelay(sql),MAX_IDLE_MS);
  const id=randomUUID();
  await db.query("insert into job_outbox(job_type,aggregate_id,idempotency_key,state,available_at) values ('process_upload',$1,$2,'retry',now()+interval '60 seconds')",[id,id]);
  const wait=await nextMediaJobDelay(sql);
  assert.ok(wait>50_000&&wait<=60_000,String(wait));
});
