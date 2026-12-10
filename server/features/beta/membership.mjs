import {createHash,createHmac,randomBytes} from 'node:crypto';
import {isIP} from 'node:net';
import {assertAccountRegion,assertRegionalAccountAge} from '../privacy/region-policy.mjs';

export const betaOrigin=()=>new URL(process.env.PUBLIC_APP_ORIGIN||'https://www.rebur.co').origin;
export const digest=value=>createHash('sha256').update(value).digest();
export function readCookie(request,name){return (request.headers.get('cookie')||'').split(';').map(value=>value.trim()).find(value=>value.startsWith(name+'='))?.slice(name.length+1)||'';}
export function betaCookie(name,value,age=604800){return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${new URL(betaOrigin()).protocol==='https:'?'; Secure':''}`;}
export function enrollmentContext(request){
  const saved=readCookie(request,'rebur_beta_device'),device=/^[A-Za-z0-9_-]{43}$/.test(saved)?saved:randomBytes(32).toString('base64url');
  const ip=(request.headers.get('x-forwarded-for')||'').split(',')[0].trim(),secret=process.env.ABUSE_HASH_SECRET||process.env.EMAIL_CODE_SECRET||process.env.RESEND_API_KEY;
  // Network headers and browser cookies are advisory signals, never proof of
  // a person's identity and never grounds to block a registration by themselves.
  const networkHash=isIP(ip)&&secret?createHmac('sha256',secret).update('beta-network:'+ip).digest():null;
  return {device,deviceHash:digest(device),networkHash,cookie:betaCookie('rebur_beta_device',device,90*86400)};
}
export async function recordBetaDevice(sql,id,context){
  await sql`insert into beta_signup_signals(account_id,device_hash,network_hash) values (${id},${context.deviceHash},${context.networkHash}) on conflict(account_id,device_hash) do update set last_seen_at=now(),network_hash=excluded.network_hash`;
  await sql`delete from beta_signup_signals where last_seen_at<now()-interval '90 days'`;
}
export async function registerBetaAccount(sql,request,{username,name,firstName=null,lastName=null,email,passwordHash,termsVersion,referral,birthday=null}){
  const context=enrollmentContext(request),token=readCookie(request,'rebur_beta_referral')||String(referral||''),ownToken=randomBytes(18).toString('base64url');
  const rows=await sql`with registered as (
      insert into user_accounts(username,display_name,first_name,last_name,email,password_hash,terms_accepted_at,terms_version,beta_access,beta_referral_token,birth_date)
      values (${username},${name},${firstName},${lastName},${email},${passwordHash},now(),${termsVersion},'pending',${ownToken},${birthday}::date) on conflict do nothing returning id,email,username,display_name
    ), context as (
      insert into beta_signup_signals(account_id,device_hash,network_hash) select id,${context.deviceHash},${context.networkHash} from registered returning account_id
    ), referral as (
      insert into beta_referrals(referred_account_id,referrer_account_id)
      select n.id,r.id from registered n join user_accounts r on r.beta_referral_token=${token}
      where r.id<>n.id and r.email_verified_at is not null and r.status in ('active','warned') on conflict do nothing returning referred_account_id
    ) select n.* from registered n join context c on c.account_id=n.id`;
  return {rows,context};
}
export async function issueWaitlistSession(sql,request,account){
  const context=enrollmentContext(request),token=randomBytes(32).toString('base64url');
  const sessionSeconds=30*86400;
  await sql`insert into beta_waitlist_sessions(token_hash,account_id,expires_at)
    values (${digest(token)},${account.id},now()+${sessionSeconds}::int*interval '1 second')`;
  await recordBetaDevice(sql,account.id,context);
  await sql`update user_accounts set beta_referral_token=${randomBytes(18).toString('base64url')} where id=${account.id} and beta_referral_token is null`;
  await sql`delete from beta_waitlist_sessions where expires_at<now()`;
  return [betaCookie('rebur_waitlist_session',token,sessionSeconds),context.cookie];
}
export async function betaMember(sql,request){
  const w=readCookie(request,'rebur_waitlist_session'),p=readCookie(request,'rebur_public_session');
  const waiting=/^[A-Za-z0-9_-]{43}$/.test(w)?w:'',publicToken=/^[A-Za-z0-9_-]{43}$/.test(p)?p:'';
  if(!waiting&&!publicToken)throw Object.assign(new Error('Sign in with your verified account to manage beta access.'),{status:401});
  assertAccountRegion();
  const [account]=await sql`select a.id,a.username,a.email,a.status,a.beta_access,a.beta_referral_token,a.created_at,a.birth_date::text birth_date from user_accounts a
    where a.email_verified_at is not null and a.status in ('active','warned') and (
      exists(select 1 from beta_waitlist_sessions s where s.account_id=a.id and s.token_hash=${digest(waiting)} and s.expires_at>now())
      or (${waiting}='' and exists(select 1 from public_sessions s where s.account_id=a.id and s.token_hash=${digest(publicToken)} and s.expires_at>now() and s.revoked_at is null and a.beta_access='approved'))
    ) limit 1`;
  if(!account)throw Object.assign(new Error('Sign in with your verified account to manage beta access.'),{status:401,code:'waitlist_sign_in_required'});
  assertRegionalAccountAge(account.birth_date);
  return account;
}
export function referralEmailIdentity(value){
  const [name='',domain='']=String(value||'').trim().toLowerCase().split('@');
  return domain==='gmail.com'?name.split('+')[0].replaceAll('.','')+'@gmail.com':name+'@'+domain;
}
export function referralDecision({sameEmail,sameDevice,recentSharedNetwork,networkBurst,referrerBurst,contextMissing}){
  if(sameEmail)return {status:'rejected',reasons:['same_email_identity']};
  const reasons=[sameDevice&&'shared_browser',recentSharedNetwork&&'related_signup_pattern',networkBurst&&'signup_cluster',referrerBurst&&'invitation_cluster',contextMissing&&'context_unavailable'].filter(Boolean);
  return {status:reasons.length?'review':'qualified',reasons};
}
export async function qualifyReferral(sql,id){
  const [row]=await sql`select r.referred_account_id,r.referrer_account_id,a.email,a.email_verified_at,a.status account_status,b.email referrer_email,b.status referrer_status,
    exists(select 1 from beta_signup_signals s join beta_signup_signals p on p.device_hash=s.device_hash where s.account_id=a.id and p.account_id=b.id) same_device,
    exists(select 1 from beta_signup_signals s join beta_signup_signals p on p.network_hash=s.network_hash where s.account_id=a.id and p.account_id=b.id and p.last_seen_at>r.created_at-interval '30 minutes' and p.first_seen_at<r.created_at+interval '30 minutes') recent_shared_network,
    (select count(distinct s.account_id) from beta_signup_signals s where s.network_hash in(select network_hash from beta_signup_signals where account_id=a.id) and s.first_seen_at>r.created_at-interval '24 hours') network_count,
    (select count(*) from beta_referrals p where p.referrer_account_id=b.id and p.status='qualified' and p.verified_at>now()-interval '24 hours') referral_count,
    not exists(select 1 from beta_signup_signals s where s.account_id=a.id and s.network_hash is not null) context_missing
    from beta_referrals r join user_accounts a on a.id=r.referred_account_id join user_accounts b on b.id=r.referrer_account_id
    where r.referred_account_id=${id} and r.status='pending_verification'`;
  if(!row||!row.email_verified_at)return;
  const decision=!['active','warned'].includes(row.account_status)||!['active','warned'].includes(row.referrer_status)?{status:'rejected',reasons:['account_ineligible']}:referralDecision({sameEmail:referralEmailIdentity(row.email)===referralEmailIdentity(row.referrer_email),sameDevice:row.same_device,recentSharedNetwork:row.recent_shared_network,networkBurst:Number(row.network_count)>3,referrerBurst:Number(row.referral_count)>=5,contextMissing:row.context_missing});
  await sql`update beta_referrals set status=${decision.status},risk_reasons=${JSON.stringify(decision.reasons)}::jsonb,verified_at=now() where referred_account_id=${id} and status='pending_verification'`;
}
