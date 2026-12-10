import {database} from '../../infrastructure/database.mjs';
import {approvedBucket,deleteObject,quarantineBucket} from '../../infrastructure/object-storage.mjs';
import {deleteHlsObjects} from '../media/hls-objects.mjs';

async function eraseAccount(sql,accountId){
  const targets=await sql`select id,'post'::text kind from public_posts where account_id=${accountId}
    union all select id,'reply'::text from public_replies where account_id=${accountId}`;
  if(targets.length){
    const ids=targets.map(target=>target.id);
    await sql`delete from moderation_text_targets where target_id=any(${ids}::uuid[])`;
  }
  await sql`delete from public_posts where account_id=${accountId}`;
  await sql`delete from public_replies where account_id=${accountId}`;
  await sql`delete from public_post_likes where account_id=${accountId}`;
  await sql`delete from public_reply_likes where account_id=${accountId}`;
  await sql`delete from public_post_engagement where account_id=${accountId}`;
  await sql`delete from public_follows where requester_id=${accountId} or recipient_id=${accountId}`;
  await sql`delete from public_follow_requests where requester_id=${accountId} or recipient_id=${accountId}`;
  await sql`delete from public_blocks where blocker_id=${accountId} or blocked_id=${accountId}`;
  await sql`delete from public_notifications where recipient_id=${accountId} or actor_id=${accountId}`;
  await sql`delete from public_account_state where account_id=${accountId}`;
  await sql`delete from support_tickets where account_id=${accountId}`;
  await sql`update user_reports set reporter_account_id=null,description=null where reporter_account_id=${accountId}`;
  await sql`delete from beta_signup_signals where account_id=${accountId}`;
  await sql`delete from beta_referrals where referred_account_id=${accountId} or referrer_account_id=${accountId}`;
  await sql`delete from beta_waitlist_sessions where account_id=${accountId}`;
  await sql`delete from beta_code_redemptions where account_id=${accountId}`;
  await sql`update moderation_cases set account_id=null where account_id=${accountId}`;
  await sql`update media_assets set state='rejected',quarantine_key='deleted/'||id::text,derivative_key=null,
    approved_key=null,poster_key=null,sha256=null,byte_size=null,required_checks_complete=false,
    fast_start_verified_at=null,video_processed_at=null,processing_version=null,updated_at=now() where account_id=${accountId}`;
  await sql`update public_profiles set bio='',private_account=true,allow_crawling=false,avatar_media_id=null,avatar_previous_id=null,updated_at=now() where account_id=${accountId}`;
  await sql`update user_accounts set username='deleted_'||replace(id::text,'-',''),display_name='Deleted account',
    first_name=null,last_name=null,email='deleted+'||id::text||'@accounts.invalid',password_hash=null,
    email_verified_at=null,birth_date=null,birth_date_corrected_at=null,username_changed_at=null,
    beta_referral_token=null,privacy_choices='{}'::jsonb,status='suspended',updated_at=now() where id=${accountId}`;
  await sql`update public_sessions set revoked_at=coalesce(revoked_at,now()) where account_id=${accountId}`;
  await sql`update email_action_tokens set used_at=coalesce(used_at,now()) where account_id=${accountId}`;
  await sql`update login_email_challenges set used_at=coalesce(used_at,now()) where account_id=${accountId}`;
}

export async function processDueAccountDeletions(dependencies={}){
  const sql=dependencies.sql||database(),remove=dependencies.deleteObject||deleteObject;
  const due=await sql`with candidate as (
      select account_id from account_deletion_requests
      where scheduled_for<=now() and (status='pending' or (status='processing' and processing_at<now()-interval '10 minutes'))
      order by scheduled_for,account_id for update skip locked limit 10
    ) update account_deletion_requests r set status='processing',processing_at=now()
      from candidate c where r.account_id=c.account_id returning r.account_id`;
  let processed=0;
  for(const item of due){
    const accountId=item.account_id;
    let databaseCleanupStarted=false;
    try{
      const assets=await sql`select quarantine_key,derivative_key,approved_key,poster_key from media_assets where account_id=${accountId}`;
      const keys=new Set();
      for(const asset of assets){
        if(asset.quarantine_key)keys.add(asset.quarantine_key);
        if(asset.derivative_key)keys.add(asset.derivative_key);
        if(asset.approved_key)keys.add(asset.approved_key);
        if(asset.poster_key)keys.add(asset.poster_key);
      }
      for(const key of keys){
        const bucket=key.startsWith('approved/')?(dependencies.approvedBucket||approvedBucket)():(dependencies.quarantineBucket||quarantineBucket)();
        if(key.endsWith('/master.m3u8'))await deleteHlsObjects(bucket,key,{remove});
        else await remove(bucket,key);
      }
      databaseCleanupStarted=true;
      await eraseAccount(sql,accountId);
      await sql`update account_deletion_requests set status='completed',processing_at=null,completed_at=now()
        where account_id=${accountId} and status='processing'`;
      processed++;
    }catch(error){
      if(!databaseCleanupStarted)await sql`update account_deletion_requests set status='pending',processing_at=null
        where account_id=${accountId} and status='processing'`;
      throw error;
    }
  }
  return processed;
}
