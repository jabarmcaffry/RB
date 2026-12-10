import {createHmac,randomBytes,randomInt} from 'node:crypto';
import {database} from '../../infrastructure/database.mjs';
import {assertEmailDeliveryConfigured,sendTransactionalEmail} from '../notifications/email-delivery.mjs';

export function loginCodeHash(challengeId,code){const secret=process.env.EMAIL_CODE_SECRET||process.env.RESEND_API_KEY||'';if(Buffer.byteLength(secret)<32)throw Object.assign(new Error('Email sign-in code secret is not configured'),{status:503,code:'auth_unavailable'});return createHmac('sha256',secret).update(`${challengeId}:${code}`).digest();}
export async function issueLoginCode(account,audience,existingId){
  assertEmailDeliveryConfigured();
  const sql=database();
  const challengeId=existingId||randomBytes(32).toString('base64url');
  const code=String(randomInt(0,1_000_000)).padStart(6,'0');
  const codeHash=loginCodeHash(challengeId,code);
  const expiresAt=new Date(Date.now()+10*60_000).toISOString();
  const resendAt=new Date(Date.now()+60_000);
  const retryAfter=resendAt.toISOString();
  const unavailable=()=>Object.assign(new Error('Wait before requesting another code, or sign in again if it expired.'),{status:409});
  if(existingId){
    // Claim the resend without replacing the last successfully sent code.
    const claimed=await sql`
      update login_email_challenges set resend_after=${retryAfter}
      where id=${challengeId} and account_id=${account.id} and audience=${audience}
        and used_at is null and expires_at>now() and resend_after<=now() and attempts<5
      returning id
    `;
    if(!claimed.length)throw unavailable();
  }else{
    const created=await sql`
      with eligible as (
        select id from user_accounts where id=${account.id} and password_hash=${account.password_hash}
          and email_verified_at is not null
          and ((${audience}='public' and status in ('active','warned') and beta_access='approved' and two_step_enabled)
            or (${audience}='admin' and status='active'))
        for update
      )
      insert into login_email_challenges(id,account_id,audience,code_hash,expires_at,resend_after)
      select ${challengeId},id,${audience},${codeHash},${expiresAt},${retryAfter} from eligible returning id
    `;
    if(!created.length)throw unavailable();
  }
  const subject=audience==='admin'?'Your Rebur Admin sign-in code':'Your Rebur sign-in code';
  try{
    await sendTransactionalEmail(account.email,subject,`${subject} is ${code}. It expires in 10 minutes. Do not share this code with anyone.`,
      `<p>${subject} is:</p><p style="font-size:24px;font-weight:700;letter-spacing:5px">${code}</p><p>It expires in 10 minutes. Do not share this code with anyone.</p>`);
  }catch{
    throw Object.assign(new Error('Could not send a sign-in code. Try again.'),{
      status:503,resendAt:existingId?resendAt.getTime():undefined,
    });
  }
  if(existingId){
    const updated=await sql`
      update login_email_challenges set code_hash=${codeHash},expires_at=${expiresAt}
      where id=${challengeId} and audience=${audience} and resend_after=${retryAfter} and used_at is null and attempts<5
      returning id
    `;
    if(!updated.length)throw unavailable();
  }
  return {challengeId,resendAt:resendAt.getTime()};
}
export function loginCodeError(error){
  const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
  if(error?.status===409)return json({error:error.message},409);
  return json({error:'Could not send a sign-in code. Try again.',resendAt:error?.resendAt},503);
}
