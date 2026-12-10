import {database} from '../../infrastructure/database.mjs';

async function deleteCount(sql,statement){
  const rows=await statement(sql);
  return Number(rows[0]?.count||0);
}

export async function cleanupExpiredAccountRecords({sql=database()}={}){
  const sessions=await deleteCount(sql,db=>db`with removed as (
    delete from public_sessions where expires_at<=now() returning 1
  ) select count(*)::int count from removed`);
  const actionTokens=await deleteCount(sql,db=>db`with removed as (
    delete from email_action_tokens where expires_at<=now() returning 1
  ) select count(*)::int count from removed`);
  const loginChallenges=await deleteCount(sql,db=>db`with removed as (
    delete from login_email_challenges where expires_at<=now() returning 1
  ) select count(*)::int count from removed`);
  const engagement=await deleteCount(sql,db=>db`with removed as (
    delete from public_post_engagement where event_day<current_date-interval '180 days' returning 1
  ) select count(*)::int count from removed`);
  return {sessions,actionTokens,loginChallenges,engagement};
}
