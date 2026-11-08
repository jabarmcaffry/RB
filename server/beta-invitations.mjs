import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {database} from './db.mjs';
import {adminSession} from './admin-auth.mjs';
import {requireAuthOrigin,rateLimit} from './public-auth.mjs';
import {betaOrigin,betaCookie,readCookie,enrollmentContext,recordBetaDevice,betaMember,digest,qualifyReferral} from './beta-membership.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const bad=(message,status=400)=>Object.assign(new Error(message),{status,code:'invalid_beta_request'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function input(request){if(request.headers.get('content-type')?.split(';')[0]!=='application/json')throw bad('Expected a JSON request.',415);try{const value=await request.json();if(!value||typeof value!=='object'||Array.isArray(value))throw 0;return value;}catch{throw bad('Expected a JSON request.');}}
const codeAlphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const codePattern=new RegExp(`^[${codeAlphabet}]{6}$`);
const legacyCodePattern=new RegExp(`^[${codeAlphabet}]{20}$`);

export function normalizeAccessCode(value){
  if(typeof value!=='string')return null;
  const text=value.toUpperCase().replace(/[\s-]/g,'');
  if(codePattern.test(text))return text;
  const legacy=text.length===22&&text.startsWith('RB')?text.slice(2):text;
  return legacyCodePattern.test(legacy)?legacy:null;
}

export function accessCodeHash(code){
  // Keep previously issued codes redeemable with their original lookup hash.
  if(code.length===20)return digest(code);
  const secret=process.env.EMAIL_CODE_SECRET||process.env.RESEND_API_KEY||'';
  if(Buffer.byteLength(secret)<32)throw bad('Beta access codes are temporarily unavailable.',503);
  return createHmac('sha256',secret).update('beta-access-code:'+code).digest();
}

export function makeAccessCode(){
  const raw=Array.from(randomBytes(6),byte=>codeAlphabet[byte&31]).join('');
  return {raw,formatted:raw.slice(0,3)+'-'+raw.slice(3)};
}

export async function redeemAccessCode(sql,accountId,hash){
  const rows=await sql`with eligible as materialized (
      select id from user_accounts where id=${accountId} and beta_access='pending' and email_verified_at is not null and status in ('active','warned') for update
    ), available as materialized (
      select c.id from beta_access_codes c join eligible a on true where c.code_hash=${hash} and not c.disabled and c.used_count<c.max_uses for update of c
    ), claimed as (
      insert into beta_code_redemptions(code_id,account_id) select c.id,a.id from available c cross join eligible a on conflict do nothing returning code_id,account_id
    ), consumed as (
      update beta_access_codes c set used_count=c.used_count+1 from claimed r where c.id=r.code_id and c.used_count<c.max_uses and not c.disabled returning c.id
    ), granted as (
      update user_accounts a set beta_access='approved',beta_approved_at=now(),updated_at=now() from claimed r join consumed c on c.id=r.code_id where a.id=r.account_id returning a.id
    ), logged as (
      insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value)
      select id::text,'beta_access_approved','user_account',id::text,${randomUUID()},'Redeemed a valid beta access code',jsonb_build_object('betaAccess','approved') from granted returning id
    ) select a.id from granted a join logged on true`;
  if(rows.length)return {approved:true,message:'Your beta access is ready. Sign in to continue.'};
  const [account]=await sql`select beta_access,status,email_verified_at from user_accounts where id=${accountId}`;
  if(account&&account.beta_access==='approved'&&['active','warned'].includes(account.status))return {approved:true,message:'You already have beta access. Sign in to continue.'};
  if(!account?.email_verified_at||!['active','warned'].includes(account.status))throw bad('This account is not eligible for beta access.',403);
  const [code]=await sql`select c.disabled,c.used_count,c.max_uses,exists(select 1 from beta_code_redemptions r where r.code_id=c.id and r.account_id=${accountId}) used_by_account from beta_access_codes c where code_hash=${hash}`;
  if(!code)throw bad('This access code does not exist.',404);
  if(code.disabled)throw bad('This access code has been disabled.',409);
  if(code.used_by_account)throw bad('You have already used this access code.',409);
  if(code.used_count>=code.max_uses)throw bad('This access code is used up.',409);
  throw bad('Could not claim access. Please try again.',409);
}

export async function handlePublicBeta(request,url,dependencies={}){
  if(url.host!==new URL(betaOrigin()).host)throw bad('Not found.',404);requireAuthOrigin(request,betaOrigin());
  const sql=dependencies.sql||database(),limit=dependencies.rateLimit||rateLimit;
  if(url.pathname==='/api/beta/context'&&request.method==='POST'){
    await limit(request,'beta-context',120,{windowSeconds:60});
    const data=await input(request),context=enrollmentContext(request),response=json({ready:true});response.headers.append('set-cookie',context.cookie);
    const token=String(data.referral||'');
    if(/^[A-Za-z0-9_-]{24}$/.test(token)&&!readCookie(request,'rebur_beta_referral')){
      const found=await sql`select id from user_accounts where beta_referral_token=${token} and email_verified_at is not null and status in ('active','warned')`;
      if(found.length)response.headers.append('set-cookie',betaCookie('rebur_beta_referral',token,30*86400));
    }
    return response;
  }
  const account=await betaMember(sql,request);
  if(url.pathname==='/api/beta/status'&&request.method==='GET'){
    await limit(request,account.id,120,{windowSeconds:60});
    const context=enrollmentContext(request);await recordBetaDevice(sql,account.id,context);
    if(!account.beta_referral_token){const [row]=await sql`update user_accounts set beta_referral_token=coalesce(beta_referral_token,${randomBytes(18).toString('base64url')}) where id=${account.id} returning beta_referral_token`;account.beta_referral_token=row.beta_referral_token;}
    const pending=await sql`select r.referred_account_id from beta_referrals r join user_accounts a on a.id=r.referred_account_id where (r.referrer_account_id=${account.id} or r.referred_account_id=${account.id}) and r.status='pending_verification' and a.email_verified_at is not null limit 20`;
    for(const row of pending)await qualifyReferral(sql,row.referred_account_id);
    const [counts]=await sql`select count(*) filter(where r.status='qualified' and a.status in ('active','warned'))::int qualified,count(*) filter(where r.status in ('pending_verification','review'))::int pending from beta_referrals r join user_accounts a on a.id=r.referred_account_id where r.referrer_account_id=${account.id}`;
    const response=json({username:account.username,approved:account.beta_access==='approved',referralUrl:betaOrigin()+'/?ref='+account.beta_referral_token,qualifiedReferrals:Number(counts.qualified),pendingReferrals:Number(counts.pending)});
    response.headers.append('set-cookie',context.cookie);return response;
  }
  if(url.pathname==='/api/beta/redeem'&&request.method==='POST'){
    await limit(request,`beta-code:${account.id}`,10,{accountWide:true});
    await limit(request,'beta-code-network',60);
    const data=await input(request),code=normalizeAccessCode(data.code);if(!code)return json({error:'This access code does not exist.'},404);
    return json(await redeemAccessCode(sql,account.id,accessCodeHash(code)));
  }
  return json({error:'Not found'},404);
}

export async function handleAdminBetaInvitations(request,url,dependencies={}){
  const actor=await (dependencies.session||adminSession)(request,['admin']),sql=dependencies.sql||database(),path=url.pathname;
  const page=Number(url.searchParams.get('page')||0);if(!Number.isSafeInteger(page)||page<0||page>10000)throw bad('Invalid invitation page.');
  if(path==='/api/admin/beta-codes'&&request.method==='GET'){const rows=await sql`select id,label,max_uses,used_count,disabled,created_at from beta_access_codes order by created_at desc,id desc limit 101 offset ${page*100}`;return json({codes:rows.slice(0,100),hasMore:rows.length>100});}
  if(path==='/api/admin/beta-codes'&&request.method==='POST'){
    const data=await input(request),label=String(data.label||'').trim(),max=Number(data.maxUses);
    if(!label||label.length>80||!Number.isSafeInteger(max)||max<1||max>10000)throw bad('Enter a label and a user limit between 1 and 10,000.');
    // Audit only that a change occurred, without preserving a code, hash,
    // label, ID, or other per-code metadata after permanent deletion.
    for(let attempt=0;attempt<5;attempt++){
      const code=makeAccessCode();
      const [row]=await sql`with created as (
        insert into beta_access_codes(code_hash,label,max_uses) values (${accessCodeHash(code.raw)},${label},${max})
        on conflict (code_hash) do nothing returning id,label,max_uses,used_count,disabled,created_at
      ), logged as (
        insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason)
        select ${actor.subject},'beta_code_created','service_setting','beta_access',${randomUUID()},'Created a limited-use beta access code' from created returning id
      ) select c.* from created c join logged on true`;
      if(row)return json({entry:row,code:code.formatted},201);
    }
    throw bad('Could not create an access code. Please try again.',503);
  }
  const codeMatch=path.match(/^\/api\/admin\/beta-codes\/([^/]+)$/);
  if(codeMatch&&uuid.test(codeMatch[1])){
    const id=codeMatch[1];
    if(request.method==='DELETE'){
      const rows=await sql`with deleted as (delete from beta_access_codes where id=${id} returning id),logged as (
        insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason)
        select ${actor.subject},'beta_code_deleted','service_setting','beta_access',${randomUUID()},'Permanently deleted an access code and its redemption records' from deleted returning id
      ) select d.id from deleted d join logged on true`;
      if(!rows.length)return json({error:'This access code does not exist.'},404);
      return json({deleted:true});
    }
    if(request.method==='PATCH'){
      const data=await input(request);if(typeof data.disabled!=='boolean')throw bad('Choose whether this code is disabled.');
      const [row]=await sql`with changed as (update beta_access_codes set disabled=${data.disabled} where id=${id} returning id,label,max_uses,used_count,disabled,created_at),logged as (
        insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason)
        select ${actor.subject},'beta_code_updated','service_setting','beta_access',${randomUUID()},${data.disabled?'Disabled an access code':'Re-enabled an access code'} from changed returning id
      ) select c.* from changed c join logged on true`;
      if(!row)return json({error:'This access code does not exist.'},404);
      return json({entry:row});
    }
  }
  if(path==='/api/admin/beta-referrals'&&request.method==='GET'){
    const status=url.searchParams.get('status')||'review';if(!['review','qualified','rejected','pending_verification'].includes(status))throw bad('Choose a valid referral state.');
    const rows=await sql`select r.*,a.username referred_username,a.email referred_email,a.email_verified_at,b.username referrer_username from beta_referrals r join user_accounts a on a.id=r.referred_account_id join user_accounts b on b.id=r.referrer_account_id where r.status=${status} order by r.created_at asc,r.referred_account_id asc limit 101 offset ${page*100}`;
    return json({referrals:rows.slice(0,100),hasMore:rows.length>100});
  }
  const referralMatch=path.match(/^\/api\/admin\/beta-referrals\/([^/]+)\/(qualify|reject)$/);
  if(referralMatch&&uuid.test(referralMatch[1])&&request.method==='POST'){
    const [,id,action]=referralMatch,data=await input(request),reason=typeof data.reason==='string'?data.reason.trim():'';
    if(!reason||reason.length>2000)throw bad('Enter a review reason up to 2,000 characters.');
    const rows=await sql`with changed as (
      update beta_referrals r set status=${action==='qualify'?'qualified':'rejected'},reviewed_at=now(),reviewed_by=${actor.subject}
      from user_accounts a,user_accounts b where r.referred_account_id=${id} and a.id=r.referred_account_id and b.id=r.referrer_account_id
        and (${action}='reject' or r.status='review' and a.email_verified_at is not null and a.status in ('active','warned') and b.status in ('active','warned')) returning r.referred_account_id
    ), logged as (
      insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason)
      select ${actor.subject},${action==='qualify'?'beta_referral_qualified':'beta_referral_rejected'},'user_account',referred_account_id::text,${randomUUID()},${reason} from changed returning id
    ) select c.referred_account_id from changed c join logged on true`;
    if(!rows.length)return json({error:'This referral is not eligible for that decision.'},409);
    return json({saved:true});
  }
  return json({error:'Not found'},404);
}
