import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {applyTestMigrations} from '../../test-support/migrations.mjs';
import {cleanupExpiredAccountRecords} from './retention.mjs';

test('retention cleanup removes only expired credentials/sessions and engagement past 180 days',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  await applyTestMigrations(db);
  const account=randomUUID(),post=randomUUID();
  await db.query(`insert into user_accounts(beta_access,id,username,display_name,email,terms_accepted_at,terms_version)
    values ('approved',$1,'retentionuser','Retention User','retention@example.test',now(),'test')`,[account]);
  await db.query(`insert into public_posts(id,account_id,body,publication_state,published_at)
    values ($1,$2,'Retention test post','published',now())`,[post,account]);
  await db.query(`insert into public_sessions(token_hash,account_id,created_at,expires_at)
    values (decode(repeat('01',32),'hex'),$1,now()-interval '3 days',now()-interval '2 days'),
           (decode(repeat('02',32),'hex'),$1,now(),now()+interval '1 day')`,[account]);
  await db.query(`insert into email_action_tokens(token_hash,account_id,purpose,created_at,expires_at)
    values (decode(repeat('03',32),'hex'),$1,'verify_email',now()-interval '3 days',now()-interval '2 days'),
           (decode(repeat('04',32),'hex'),$1,'reset_password',now(),now()+interval '1 day')`,[account]);
  await db.query(`insert into login_email_challenges(id,account_id,code_hash,created_at,expires_at,resend_after)
    values ('expired',$1,decode(repeat('05',32),'hex'),now()-interval '3 days',now()-interval '2 days',now()-interval '3 days'),
           ('active',$1,decode(repeat('06',32),'hex'),now(),now()+interval '1 day',now()+interval '1 minute')`,[account]);
  await db.query(`insert into public_post_engagement(post_id,account_id,kind,context,event_day,created_at)
    values ($1,$2,'impression','feed',current_date-181,now()-interval '181 days'),
           ($1,$2,'click','feed',current_date-180,now()-interval '180 days'),
           ($1,$2,'read','feed',current_date,now())`,[post,account]);

  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  assert.deepEqual(await cleanupExpiredAccountRecords({sql}),{sessions:1,actionTokens:1,loginChallenges:1,engagement:1});
  assert.equal((await db.query('select count(*)::int count from public_sessions where account_id=$1',[account])).rows[0].count,1);
  assert.equal((await db.query('select count(*)::int count from email_action_tokens where account_id=$1',[account])).rows[0].count,1);
  assert.equal((await db.query('select count(*)::int count from login_email_challenges where account_id=$1',[account])).rows[0].count,1);
  assert.equal((await db.query('select count(*)::int count from public_post_engagement where account_id=$1',[account])).rows[0].count,2);
});
