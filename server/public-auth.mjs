import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import { database } from './db.mjs';
import {profileNameParts} from './profile-names.mjs';
import legalVersion from '../src/legal-version.json' with {type:'json'};
import {automatedEmailNotice} from './support-contact.mjs';
import {registerBetaAccount,issueWaitlistSession,betaCookie,readCookie,digest,qualifyReferral,betaMember} from './beta-membership.mjs';
import {assertAccountRegion,assertRegionalAccountAge,regionalBirthDateCutoff} from './region-policy.mjs';
import {checkBirthday,defaultMinimumAge} from './birthday.mjs';
import {clearAccountActivity} from './account-activity.mjs';
import {privacyState} from './privacy-policy.mjs';
import {verifyTurnstile} from './turnstile.mjs';
const scrypt=promisify(scryptCallback);
const cookieName='rebur_public_session';
const termsVersion=legalVersion.version;
const accountEntryRoutes=new Set([
  '/api/auth/signup/eligibility','/api/auth/signup','/api/auth/verification/resend',
  '/api/auth/login','/api/auth/login/verify-code','/api/auth/login/resend',
]);
const tokenHash=value=>createHash('sha256').update(value).digest();
const emailKey=value=>String(value||'').trim().toLowerCase();
const origin=()=>{if(!process.env.PUBLIC_APP_ORIGIN)throw Object.assign(new Error('Public app origin is not configured'),{status:503,code:'auth_unavailable'});return new URL(process.env.PUBLIC_APP_ORIGIN).origin;};
const escapeHtml=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
function cookies(request){return Object.fromEntries((request.headers.get('cookie')||'').split(';').map(part=>part.trim().split(/=(.*)/s,2)).filter(([key,value])=>key&&value!==undefined).map(([key,value])=>[key,decodeURIComponent(value)]));}
function cookie(value,age){const https=new URL(origin()).protocol==='https:';const secure=https?'; Secure':'';const sameSite=https?'None':'Lax';return `${cookieName}=${encodeURIComponent(value)}; HttpOnly; SameSite=${sameSite}; Path=/; Max-Age=${age}${secure}`;}
export function requireAuthOrigin(request,trustedOrigin){
  if(['GET','HEAD','OPTIONS'].includes(request.method))return;
  const source=request.headers.get('origin');
  const site=request.headers.get('sec-fetch-site');
  if((source!==null&&source!==trustedOrigin)||(site!==null&&site!=='same-origin'&&site!=='none')){
    throw Object.assign(new Error('This request must come from Rebur.'),{status:403,code:'invalid_origin'});
  }
}
function assertPublicHost(request){
  const trustedOrigin=origin();
  if(new URL(request.url).host.toLowerCase()!==new URL(trustedOrigin).host.toLowerCase())throw Object.assign(new Error('Public API is only available on www.rebur.co'),{status:404,code:'not_found'});
  requireAuthOrigin(request,trustedOrigin);
}
async function input(request){if(Number(request.headers.get('content-length')||0)>16_384)throw Object.assign(new Error('Request body too large'),{status:413,code:'payload_too_large'});if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Object.assign(new Error('Expected a JSON body'),{status:415,code:'invalid_content_type'});try{const value=await request.json();if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();return value;}catch{throw Object.assign(new Error('Expected a JSON body'),{status:400,code:'invalid_json'});}}
function mailConfig(){if(!process.env.RESEND_API_KEY||!process.env.EMAIL_FROM)throw Object.assign(new Error('Resend email delivery is not configured'),{status:503,code:'email_unavailable'});}
export async function sendMail(to,subject,text,html){mailConfig();const notice=automatedEmailNotice();const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:`Bearer ${process.env.RESEND_API_KEY}`,'content-type':'application/json'},body:JSON.stringify({from:process.env.EMAIL_FROM,to:[to],subject,text:text+notice.text,html:html+notice.html}),signal:AbortSignal.timeout(12_000)});if(!response.ok)throw Object.assign(new Error('Email delivery failed'),{status:503,code:'email_delivery_failed'});}
async function issueEmailToken(account,purpose,targetEmail){
  const verify=purpose==='verify_email',changeEmail=purpose==='change_email',token=randomBytes(32).toString('base64url'),expires=new Date(Date.now()+(verify||changeEmail?24:1)*60*60_000);
  await database()`insert into email_action_tokens(token_hash,account_id,purpose,target_email,expires_at) values (${tokenHash(token)},${account.id},${purpose},${targetEmail||null},${expires.toISOString()})`;
  const link=`${origin()}/api/auth/${verify?'verify':changeEmail?'email-change/confirm':'reset'}?token=${encodeURIComponent(token)}`;
  const subject=verify?'Verify your email for Rebur Beta':changeEmail?'Confirm your new Rebur email':'Reset your Rebur password';
  const copy=verify?'Verify your email to finish joining the Rebur beta waitlist and reserve your username. Full account access requires approval. We will email you when access is ready.':changeEmail?'Confirm this address to change the email on your Rebur account.':'Use this link to reset your Rebur password.';
  const expiry=`This link expires in ${verify||changeEmail?'24 hours':'1 hour'}. If you did not request it, ignore this message.`;
  await sendMail(changeEmail?targetEmail:account.email,subject,`${copy}\n\n${link}\n\n${expiry}`,`<p>${escapeHtml(copy)}</p><p><a href="${escapeHtml(link)}">${verify?'Verify email':changeEmail?'Confirm email':'Reset password'}</a></p><p>${escapeHtml(expiry)}</p>`);
}
async function hashPassword(password){const salt=randomBytes(16);const derived=await scrypt(password,salt,64,{N:65536,r:8,p:1,maxmem:128*1024*1024});return `scrypt$65536$8$1$${salt.toString('hex')}$${Buffer.from(derived).toString('hex')}`;}
function loginCodeHash(challengeId,code){const secret=process.env.EMAIL_CODE_SECRET||process.env.RESEND_API_KEY||'';if(Buffer.byteLength(secret)<32)throw Object.assign(new Error('Email sign-in code secret is not configured'),{status:503,code:'auth_unavailable'});return createHmac('sha256',secret).update(`${challengeId}:${code}`).digest();}
async function issueLoginCode(account,audience,existingId){
  mailConfig();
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
    await sendMail(account.email,subject,`${subject} is ${code}. It expires in 10 minutes. Do not share this code with anyone.`,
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
  if(error?.status===409)return json({error:error.message},409);
  return json({error:'Could not send a sign-in code. Try again.',resendAt:error?.resendAt},503);
}
async function verifyPassword(password,encoded){const parts=String(encoded||'').split('$');if(parts.length!==6||parts[0]!=='scrypt'||parts[1]!=='65536'||parts[2]!=='8'||parts[3]!=='1')return false;try{const expected=Buffer.from(parts[5],'hex');const actual=Buffer.from(await scrypt(password,Buffer.from(parts[4],'hex'),expected.length,{N:65536,r:8,p:1,maxmem:128*1024*1024}));return expected.length===actual.length&&timingSafeEqual(expected,actual);}catch{return false;}}
export async function verifyAccountPassword(password,encoded){return verifyPassword(password,encoded);}
export {issueLoginCode,loginCodeHash};
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const invalidBirthday=()=>json({error:'Enter a valid birthday.',code:'invalid_birthday'},400);
const birthdaySupport=()=>json({error:'Contact support to change your birthday again.',code:'birthday_support_required'},409);
const birthdayDetails=row=>({
  birthday:row.birth_date,canCorrect:!row.birth_date_corrected_at,
  ...privacyState(row,row.privacy_choices||{}),
});
export function signupBirthdayError(request,birthday,{cookieWriter=betaCookie}={}){
  const minimumAge=assertAccountRegion();
  const now=new Date();
  const result=checkBirthday(birthday,now);
  const baseCookie='rebur_signup_age_block';
  const regionalCookie=`${baseCookie}_${minimumAge}`;
  const regionalUnderage=minimumAge>defaultMinimumAge&&checkBirthday(birthday,now,minimumAge)==='underage';
  const blocked=readCookie(request,baseCookie)==='1'||(minimumAge>defaultMinimumAge&&readCookie(request,regionalCookie)==='1');
  if(result==='underage'||regionalUnderage||blocked){
    const response=json({error:'You aren’t eligible to create a Rebur account.',code:'signup_age_ineligible'},403);
    if(!blocked)response.headers.append('set-cookie',cookieWriter(result==='underage'?baseCookie:regionalCookie,'1',86400));
    return response;
  }
  if(result==='invalid')return invalidBirthday();
}

async function handleBirthday(request){
  const sql=database(),account=await betaMember(sql,request);
  const [current]=await sql`select privacy_choices::text privacy_choices,birth_date::text birth_date,birth_date_corrected_at,password_hash
    from user_accounts where id=${account.id}`;
  if(!current)return json({error:'Sign in to manage your birthday.'},401);
  if(request.method==='GET')return json(birthdayDetails(current));

  const data=await input(request),birthday=data.birthday;
  const eligibility=checkBirthday(birthday);
  if(eligibility==='invalid')return invalidBirthday();
  if(birthday===current.birth_date)return json(birthdayDetails(current));
  if(current.birth_date_corrected_at)return birthdaySupport();
  await rateLimit(request,`${account.id}:birthday`,5,{accountWide:true});
  if(typeof data.password!=='string'||!data.password||data.password.length>128||!await verifyPassword(data.password,current.password_hash)){
    return json({error:'Enter your current password to confirm this change.'},403);
  }

  if(eligibility==='underage'){
    const [restricted]=await sql`with changed as (
        update user_accounts set status='suspended',birth_date=null,birth_date_corrected_at=now(),updated_at=now()
        where id=${account.id} and status in ('active','warned') and password_hash=${current.password_hash}
          and birth_date_corrected_at is null and birth_date is not distinct from ${current.birth_date}::date returning id
      ), revoked_public as (
        update public_sessions s set revoked_at=now() from changed c where s.account_id=c.id and s.revoked_at is null
      ), revoked_waitlist as (
        delete from beta_waitlist_sessions s using changed c where s.account_id=c.id
      ), revoked_admin as (
        update admin_sessions s set revoked_at=now() from changed c
        where s.subject='email_account:'||c.id::text and s.revoked_at is null
      ), invalidated_codes as (
        update login_email_challenges l set used_at=now() from changed c where l.account_id=c.id and l.used_at is null
      ), logged as (
        insert into audit_events(event_type,entity_type,entity_id,request_id,reason)
        select 'account_age_restricted','user_account',id::text,${randomUUID()},'Age eligibility review required' from changed
      ) select id from changed`;
    if(!restricted)return json({error:'Your account changed. Reopen birthday settings and try again.'},409);
    const response=json({error:'Your account is restricted because it does not meet Rebur’s minimum age. Contact support if this was a mistake.',code:'account_age_restricted'},403);
    response.headers.append('set-cookie',cookie('',0));
    response.headers.append('set-cookie',betaCookie('rebur_waitlist_session','',0));
    return response;
  }

  const [updated]=await sql`update user_accounts set birth_date=${birthday}::date,privacy_choices='{}'::jsonb,
    birth_date_corrected_at=case when birth_date is null then null else now() end,updated_at=now()
    where id=${account.id} and status in ('active','warned') and password_hash=${current.password_hash}
      and birth_date_corrected_at is null and birth_date is not distinct from ${current.birth_date}::date
    returning id,birth_date::text birth_date,birth_date_corrected_at`;
  if(!updated)return json({error:'Your account changed. Reopen birthday settings and try again.'},409);
  if(privacyState(updated).activityRestricted)await clearAccountActivity(sql,account.id);
  return json(birthdayDetails(updated));
}
const termsChanged=()=>json({error:'Rebur’s terms have changed. Reload this page to review the current version.',code:'terms_version_changed'},409);
const actionTokenPattern=/^[A-Za-z0-9_-]{40,60}$/;
function accountActionPage({title,description,action,token,accountEmail,buttonLabel='Back to Rebur',status=200}){
  const verify=action==='verify';
  const reset=action==='reset';
  const changeEmail=action==='email-change/confirm';
  const form=action?`<form method="post" action="/api/auth/${action}">
    <input type="hidden" name="token" value="${escapeHtml(token)}">
    ${reset?'<label>New password<input type="password" name="password" minlength="12" maxlength="128" required autocomplete="new-password"></label>':changeEmail?`<p>New address: <strong>${escapeHtml(accountEmail)}</strong></p>`:''}
    <button class="action-primary" type="submit">${buttonLabel}</button>
  </form><a class="action-back" href="/">Back to Rebur</a>`:`<a class="action-primary" href="/">${buttonLabel}</a>`;
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>${title} · Rebur</title>
  <link rel="icon" href="/favicon.ico" type="image/x-icon">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">
  <link rel="stylesheet" href="/account-action.css">
</head>
<body>
  <main class="action-card">
    <header class="action-brand"><img src="/logo.svg" width="22" height="24" alt="">Rebur${verify?'<span class="action-badge">Beta</span>':''}</header>
    <div class="action-content">
      ${verify?`<span class="action-icon" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>
        </svg>
      </span>`:''}
      <h1>${title}</h1>
      <p>${description}</p>
      ${form}
    </div>
  </main>
</body>
</html>`,{status,headers:{
    'content-type':'text/html; charset=utf-8',
    'cache-control':'no-store',
    'referrer-policy':'strict-origin',
    'x-robots-tag':'noindex, nofollow',
    'x-content-type-options':'nosniff',
    'content-security-policy':"default-src 'none'; img-src 'self'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  }});
}
function invalidActionLink(browser=false){
  if(browser)return accountActionPage({
    title:'This link is unavailable',
    description:'It may have expired or already been used. Go back to Rebur to request a new link.',
    status:400,
  });
  return new Response('This link is invalid, expired, or already used.',{status:400,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}});
}
function publicLoginResponse(account,token){
  const response=json({user:{id:account.id,email:account.email,username:account.username,name:account.display_name,firstName:account.first_name,lastName:account.last_name,postAudience:account.post_audience||'everyone',twoStepEnabled:account.two_step_enabled}});
  response.headers.append('set-cookie',cookie(token,30*24*60*60));
  response.headers.append('set-cookie',betaCookie('rebur_waitlist_session','',0));
  return response;
}
export function rateLimitScope(request){const route=new URL(request.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi,':id');return `${request.method}:${route}`;}
export async function rateLimit(request,key,limit=8,{accountWide=false,windowSeconds=900}={}){
  const client=accountWide?'account':(request.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim();
  // Keep the existing authentication buckets; short activity windows are separate.
  const scope=rateLimitScope(request)+(windowSeconds===900?'':`|window:${windowSeconds}`);
  const digest=tokenHash(`${client}|${key}|${scope}`);
  const rows=await database()`insert into auth_rate_limits(key_hash,window_started_at,attempts) values (${digest},now(),1) on conflict(key_hash) do update set attempts=case when auth_rate_limits.window_started_at<now()-make_interval(secs=>${windowSeconds}) then 1 else auth_rate_limits.attempts+1 end,window_started_at=case when auth_rate_limits.window_started_at<now()-make_interval(secs=>${windowSeconds}) then now() else auth_rate_limits.window_started_at end,updated_at=now() returning attempts,window_started_at`;
  if(Number(rows[0]?.attempts)>limit){
    const retryAfter=Math.max(1,Math.ceil((new Date(rows[0].window_started_at).getTime()+windowSeconds*1000-Date.now())/1000));
    throw Object.assign(new Error('Too many attempts. Try again shortly.'),{status:429,code:'rate_limited',retryAfter});
  }
}

export async function publicSession(request,{allowUnacceptedTerms=false,allowRestrictedRegion=false,includeHomePreferences=false}={}){assertPublicHost(request);const token=cookies(request)[cookieName];if(!token||token.length>128)throw Object.assign(new Error('Sign in required'),{status:401,code:'unauthorized'});if(!allowRestrictedRegion)assertAccountRegion();const rows=await database()`select a.privacy_choices::text privacy_choices,a.id,a.email,a.username,a.display_name,a.first_name,a.last_name,a.status,a.beta_access,a.two_step_enabled,a.birth_date::text birth_date,a.terms_accepted_at,a.terms_version,case when ${includeHomePreferences}::boolean then (select jsonb_build_object('homepage',state->>'homepage','followingFeed',state->'settings'->'followingFeed') from public_account_state where account_id=a.id) end home_preferences,p.bio,p.private_account,p.allow_crawling,p.allow_replies,p.allow_mentions,p.post_audience,(select avatar_id from public_profile_photos where account_id=a.id) avatar_id,(select avatar_review from public_profile_photos where account_id=a.id) avatar_review from public_sessions s join user_accounts a on a.id=s.account_id left join public_profiles p on p.account_id=a.id where s.token_hash=${tokenHash(token)} and s.revoked_at is null and s.expires_at>now() and a.email_verified_at is not null and a.status in ('active','warned') and a.beta_access='approved' and not exists(select 1 from account_deletion_requests d where d.account_id=a.id and d.status in ('processing','completed')) limit 1`;if(!rows.length)throw Object.assign(new Error('Sign in required'),{status:401,code:'unauthorized'});if(!allowRestrictedRegion)assertRegionalAccountAge(rows[0].birth_date);if(!allowUnacceptedTerms&&(!rows[0].terms_accepted_at||rows[0].terms_version!==termsVersion))throw Object.assign(new Error('Review the updated Rebur policies to continue.'),{status:428,code:'terms_required'});await database()`update public_sessions set last_seen_at=now() where token_hash=${tokenHash(token)}`;const account=rows[0],privacy=privacyState(account,account.privacy_choices||{});return {...account,privacy,activity_restricted:privacy.activityRestricted,personalization_restricted:privacy.personalizationRestricted,analytics_restricted:privacy.analyticsRestricted,autoplay_restricted:privacy.autoplayRestricted};}
export function publicSessionHash(request){const token=cookies(request)[cookieName];if(!token||token.length>128)throw Object.assign(new Error('Sign in required'),{status:401,code:'unauthorized'});return tokenHash(token);}
async function notifyNewDevice(account,userAgent,token){if(!userAgent||!process.env.RESEND_API_KEY||!process.env.EMAIL_FROM)return;try{const sql=database(),[preferences,seen]=await Promise.all([sql`select state->'settings'->>'loginAlerts' enabled from public_account_state where account_id=${account.id}`,sql`select 1 from public_sessions where account_id=${account.id} and user_agent=${userAgent} and token_hash<>${tokenHash(token)} and revoked_at is null limit 1`]);if(preferences[0]?.enabled!=='true'||seen.length)return;await sendMail(account.email,'New sign-in to your Rebur account',`A sign-in to your Rebur account used a device or browser that has not signed in before. If this was you, no action is needed. If it was not you, change your password and sign out of other sessions.`,`<p>A sign-in to your Rebur account used a device or browser that has not signed in before.</p><p>If this was you, no action is needed. If it was not you, change your password and sign out of other sessions.</p>`);}catch{console.error('Login alert delivery failed.');}}

export async function handlePublicAuth(request,url){assertPublicHost(request);const {pathname}=url;
  if(request.method==='POST'&&accountEntryRoutes.has(pathname))assertAccountRegion();
  if(pathname==='/api/auth/signup/eligibility'&&request.method==='POST'){
    const data=await input(request);
    await verifyTurnstile(request,data.turnstileToken,'signup_eligibility');
    const {birthday}=data;
    return signupBirthdayError(request,birthday)||json({eligible:true});
  }
  if(pathname==='/api/auth/birthday'&&['GET','POST'].includes(request.method))return handleBirthday(request);
  if(pathname==='/api/auth/signup'&&request.method==='POST'){
    const data=await input(request);
    await verifyTurnstile(request,data.turnstileToken,'signup');
    const birthdayError=signupBirthdayError(request,data.birthday);
    if(birthdayError)return birthdayError;
    const email=emailKey(data.email);const username=String(data.username||'').trim().toLowerCase();const parts=profileNameParts(data);const name=parts?.name??String(data.name||'').trim();const password=String(data.password||'');await rateLimit(request,email||'signup',5);
    if(data.acceptTerms!==true)return json({error:'Agree to the Terms and Community Guidelines and acknowledge the Privacy Policy to create an account.'},400);
    if(data.termsVersion!==termsVersion)return termsChanged();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return json({error:'Enter a valid email address.'},400);
    if(!/^[a-z0-9_]{3,20}$/.test(username))return json({error:'Use 3–20 letters, numbers, or underscores for your username.'},400);
    if(!name||name.length>50)return json({error:'Enter a name up to 50 characters.'},400);
    if(password.length<12||password.length>128)return json({error:'Password must be 12–128 characters.'},400);
    mailConfig();const passwordHash=await hashPassword(password);
    const {rows,context}=await registerBetaAccount(database(),request,{...parts,username,name,email,passwordHash,termsVersion,referral:data.referral,birthday:data.birthday});
    const reply=(body,status)=>{const response=json(body,status);response.headers.append('set-cookie',context.cookie);return response;};
    if(!rows.length){const taken=await database()`select 1 from user_accounts where lower(username)=${username}`;if(taken.length)return reply({error:'That username is already reserved. Choose another username, or sign in if it is yours.',code:'username_unavailable'},409);}
    if(rows.length){try{await issueEmailToken(rows[0],'verify_email');}catch(error){console.error('Verification email failed:',error.code||'email_error');return reply({error:'Your waitlist registration was saved, but we could not send the verification email. Try resending it.',code:'verification_delivery_failed'},503);}}
    return reply({message:'If those account details are available, a verification email is on its way. Confirm your email to reserve your place on the Rebur beta waitlist. Full account access requires approval.'},202);
  }
  if(pathname==='/api/auth/verification/resend'&&request.method==='POST'){
    const data=await input(request);await verifyTurnstile(request,data.turnstileToken,'verification_resend');const identifier=emailKey(data.identifier??data.email).replace(/^@/,'');await rateLimit(request,identifier.slice(0,254)||'resend',4);mailConfig();const rows=await database()`select id,email from user_accounts where (lower(email)=${identifier} or lower(username)=${identifier}) and email_verified_at is null limit 1`;if(rows.length){await rateLimit(request,`verification:${rows[0].id}`,4,{accountWide:true});try{await issueEmailToken(rows[0],'verify_email');}catch{}}return json({message:'If verification is needed, a new message is on its way.'},202);
  }
  if(pathname==='/api/auth/login'&&request.method==='POST'){
    const data=await input(request);
    await verifyTurnstile(request,data.turnstileToken,'login');
    const supplied=emailKey(data.identifier??data.email),identifier=supplied.startsWith('@')?supplied.slice(1):supplied,password=typeof data.password==='string'?data.password:'';
    await rateLimit(request,identifier.slice(0,254)||'login',10);
    if(!identifier||identifier.length>254||!password||password.length>128)return json({error:'Username, email, or password is incorrect.'},401);
    const sql=database();
    const [account]=await sql`select id,email,username,display_name,first_name,last_name,password_hash,email_verified_at,status,beta_access,two_step_enabled,birth_date::text birth_date,(select post_audience from public_profiles where account_id=user_accounts.id) post_audience from user_accounts where lower(email)=${identifier} or lower(username)=${identifier} limit 1`;
    if(account)await rateLimit(request,`password-login:${account.id}`,10,{accountWide:true});
    const valid=await verifyPassword(password,account?.password_hash||`scrypt$65536$8$1$${'0'.repeat(32)}$${'0'.repeat(128)}`);
    if(!account||!valid)return json({error:'Username, email, or password is incorrect.'},401);
    assertRegionalAccountAge(account.birth_date);
    if(!account.email_verified_at)return json({error:'Verify your email first. Use the link we sent, then sign in.',code:'email_not_verified'},403);
    if(!['active','warned'].includes(account.status))return json({error:'This account is not currently allowed to sign in.'},403);
    if(account.beta_access!=='approved'){
      const response=json({waitlisted:true,username:account.username,email:account.email,message:'Your email is verified and your username is reserved. We will email you when your Rebur beta access is approved.'},202);
      for(const value of await issueWaitlistSession(sql,request,account))response.headers.append('set-cookie',value);
      const oldToken=readCookie(request,'rebur_public_session');
      if(oldToken)await sql`update public_sessions set revoked_at=now() where token_hash=${digest(oldToken)} and revoked_at is null`;
      response.headers.append('set-cookie',cookie('',0));return response;
    }
    if(account.two_step_enabled){
      try{const [name,domain]=account.email.split('@');return json({twoStepRequired:true,emailHint:`${name.slice(0,1)}***@${domain}`,...await issueLoginCode(account,'public')},202);}
      catch(error){return loginCodeError(error);}
    }
    const userAgent=(request.headers.get('user-agent')||'').slice(0,1000);
    const token=randomBytes(32).toString('base64url');
    const session=await sql`
      with eligible as (
        select id from user_accounts where id=${account.id} and password_hash=${account.password_hash}
          and status in ('active','warned') and beta_access='approved' and email_verified_at is not null and not two_step_enabled
        for update
      )
      insert into public_sessions(token_hash,account_id,expires_at,user_agent)
      select ${tokenHash(token)},id,now()+interval '30 days',${userAgent} from eligible returning account_id
    `;
    if(!session.length)return json({error:'Sign-in security changed. Please sign in again.'},409);
    void notifyNewDevice(account,userAgent,token);
    return publicLoginResponse(account,token);
  }
  if(pathname==='/api/auth/login/verify-code'&&request.method==='POST'){
    const data=await input(request);
    await verifyTurnstile(request,data.turnstileToken,'login_verify');
    const challengeId=String(data.challengeId||''),code=String(data.code||'');
    if(!/^[A-Za-z0-9_-]{40,60}$/.test(challengeId)||!/^\d{6}$/.test(code))return json({error:'Enter the six-digit code we emailed you.'},400);
    await rateLimit(request,`login-code:${challengeId}`,10);
    const sql=database();
    const [challenge]=await sql`
      update login_email_challenges set attempts=attempts+1
      where id=${challengeId} and audience='public' and used_at is null and expires_at>now() and attempts<5
      returning account_id,code_hash
    `;
    if(!challenge)return json({error:'That sign-in code expired or has too many attempts. Sign in again for a new code.'},401);
    const expected=loginCodeHash(challengeId,code);
    if(expected.length!==challenge.code_hash.length||!timingSafeEqual(expected,challenge.code_hash))return json({error:'That code is incorrect. Check your email and try again.'},401);
    const birthDateCutoff=regionalBirthDateCutoff();
    const userAgent=(request.headers.get('user-agent')||'').slice(0,1000);
    const token=randomBytes(32).toString('base64url');
    const [account]=await sql`
      with eligible as (
        select id,email,username,display_name,first_name,last_name,two_step_enabled,(select post_audience from public_profiles where account_id=user_accounts.id) post_audience from user_accounts
        where id=${challenge.account_id} and status in ('active','warned') and beta_access='approved' and email_verified_at is not null and two_step_enabled
          and (${birthDateCutoff}::date is null or birth_date<=${birthDateCutoff}::date)
        for update
      ), consumed as (
        update login_email_challenges c set used_at=now() from eligible a
        where c.id=${challengeId} and c.account_id=a.id and c.audience='public'
          and c.used_at is null and c.expires_at>now() and c.code_hash=${expected}
        returning c.account_id
      ), session as (
        insert into public_sessions(token_hash,account_id,expires_at,user_agent)
        select ${tokenHash(token)},account_id,now()+interval '30 days',${userAgent} from consumed returning account_id
      )
      select a.* from eligible a join session s on s.account_id=a.id
    `;
    if(!account)return json({error:'That sign-in code was already used or expired. Sign in again.'},401);
    void notifyNewDevice(account,userAgent,token);
    return publicLoginResponse(account,token);
  }
  if(pathname==='/api/auth/login/resend'&&request.method==='POST'){
    const data=await input(request);
    await verifyTurnstile(request,data.turnstileToken,'login_resend');
    const challengeId=String(data.challengeId||'');
    if(!/^[A-Za-z0-9_-]{40,60}$/.test(challengeId))return json({error:'Sign in again to request a new code.'},400);
    await rateLimit(request,`login-resend:${challengeId}`,8);
    const [account]=await database()`
      select a.id,a.email from login_email_challenges c join user_accounts a on a.id=c.account_id
      where c.id=${challengeId} and c.audience='public' and c.used_at is null and c.expires_at>now()
        and c.resend_after<=now() and c.attempts<5 and a.status in ('active','warned') and a.beta_access='approved'
        and a.email_verified_at is not null and a.two_step_enabled
    `;
    if(!account)return json({error:'Wait before requesting another code, or sign in again if it expired.'},429);
    try{const {resendAt}=await issueLoginCode(account,'public',challengeId);return json({resendAt});}
    catch(error){return loginCodeError(error);}
  }
  if(pathname==='/api/auth/two-step'&&request.method==='POST'){
    const user=await publicSession(request);
    const {enabled,password}=await input(request);
    if(typeof enabled!=='boolean')return json({error:'Choose whether two-step sign-in is on or off.'},400);
    const sql=database();
    let passwordHash=null;
    if(enabled)mailConfig();
    else{
      if(typeof password!=='string'||!password.length||password.length>128)return json({error:'Enter your current password to turn off two-step verification.'},400);
      await rateLimit(request,user.id,5,{accountWide:true});
      const [account]=await sql`select password_hash from user_accounts where id=${user.id}`;
      passwordHash=account?.password_hash;
      if(!await verifyPassword(password,passwordHash))return json({error:'Your current password is incorrect.'},403);
    }
    const [account]=await sql`
      with account as (
        update user_accounts set two_step_enabled=${enabled},updated_at=now()
        where id=${user.id} and email_verified_at is not null and status in ('active','warned') and beta_access='approved'
          and (${enabled} or password_hash=${passwordHash})
        returning id,two_step_enabled
      ), invalidated as (
        update login_email_challenges set used_at=now()
        where account_id=(select id from account) and audience='public' and used_at is null
          and not (select two_step_enabled from account)
        returning id
      )
      select two_step_enabled from account
    `;
    if(!account)return json({error:'Sign-in security changed. Please try again.'},409);
    return json({enabled:account.two_step_enabled});
  }
  if(pathname==='/api/auth/password/change'&&request.method==='POST'){
    const user=await publicSession(request),data=await input(request),currentPassword=typeof data.currentPassword==='string'?data.currentPassword:'',newPassword=typeof data.newPassword==='string'?data.newPassword:'';
    if(currentPassword.length>128||newPassword.length<12||newPassword.length>128)return json({error:'Enter your current password and a new password of 12–128 characters.'},400);
    await rateLimit(request,`${user.id}:password-change`,5,{accountWide:true});
    const sql=database(),[account]=await sql`select password_hash from user_accounts where id=${user.id} and status in ('active','warned') and beta_access='approved'`;
    if(!account||!await verifyPassword(currentPassword,account.password_hash))return json({error:'Your current password is incorrect.'},403);
    if(await verifyPassword(newPassword,account.password_hash))return json({error:'Choose a password you have not used for this account.'},400);
    const newHash=await hashPassword(newPassword),currentToken=publicSessionHash(request);
    const changed=await sql`with account as (
        update user_accounts set password_hash=${newHash},updated_at=now()
        where id=${user.id} and password_hash=${account.password_hash} and status in ('active','warned') and beta_access='approved'
        returning id
      ), revoked as (
        update public_sessions set revoked_at=now() where account_id in(select id from account)
          and token_hash<>${currentToken} and revoked_at is null
      ), codes as (
        update login_email_challenges set used_at=now() where account_id in(select id from account) and used_at is null
      ), links as (
        update email_action_tokens set used_at=now() where account_id in(select id from account) and used_at is null
      ) select id from account`;
    if(!changed.length)return json({error:'Your account changed. Please try again.'},409);
    return json({changed:true});
  }
  if(pathname==='/api/auth/email-change'&&request.method==='POST'){
    const user=await publicSession(request),data=await input(request),email=emailKey(data.email),password=typeof data.password==='string'?data.password:'';
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return json({error:'Enter a valid email address.'},400);
    if(password.length>128)return json({error:'Enter your current password to confirm this change.'},400);
    await rateLimit(request,`${user.id}:email-change`,5,{accountWide:true});
    const sql=database(),[account]=await sql`select id,email,password_hash from user_accounts where id=${user.id} and status in ('active','warned') and beta_access='approved'`;
    if(!account||!await verifyPassword(password,account.password_hash))return json({error:'Your current password is incorrect.'},403);
    if(email===emailKey(account.email))return json({error:'That is already the email on your account.'},400);
    if((await sql`select 1 from user_accounts where lower(email)=${email} and id<>${user.id} limit 1`).length)return json({error:'That email address is already associated with another account.'},409);
    await sql`update email_action_tokens set used_at=now() where purpose='change_email' and used_at is null and expires_at<=now()`;
    await sql`update email_action_tokens set used_at=now() where account_id=${user.id} and purpose='change_email' and used_at is null`;
    const token=randomBytes(32).toString('base64url');
    const inserted=await sql`insert into email_action_tokens(token_hash,account_id,purpose,target_email,expires_at)
      values (${tokenHash(token)},${user.id},'change_email',${email},now()+interval '24 hours') on conflict do nothing returning token_hash`;
    if(!inserted.length)return json({error:'That email address already has a pending change request.'},409);
    try{
      const link=`${origin()}/api/auth/email-change/confirm?token=${encodeURIComponent(token)}`;
      await sendMail(email,'Confirm your new Rebur email',`Confirm this address to change the email on your Rebur account.\n\n${link}\n\nThis link expires in 24 hours. If you did not request it, ignore this message.`,`<p>Confirm this address to change the email on your Rebur account.</p><p><a href="${escapeHtml(link)}">Confirm email</a></p><p>This link expires in 24 hours. If you did not request it, ignore this message.</p>`);
    }catch(error){
      await sql`update email_action_tokens set used_at=now() where token_hash=${tokenHash(token)} and used_at is null`;
      throw error;
    }
    return json({verificationSent:true,message:'Check the new address for a confirmation link. Your current email stays active until you confirm it.'},202);
  }
  if(pathname==='/api/auth/terms/accept'&&request.method==='POST'){
    const user=await publicSession(request,{allowUnacceptedTerms:true}),data=await input(request);
    if(data.acceptTerms!==true)return json({error:'Agree to the Terms and Community Guidelines and acknowledge the Privacy Policy to continue.'},400);
    if(data.termsVersion!==termsVersion)return termsChanged();
    await database()`update user_accounts set terms_accepted_at=now(),terms_version=${termsVersion},updated_at=now() where id=${user.id}`;
    return json({accepted:true,termsVersion});
  }
  if(pathname==='/api/auth/session'&&request.method==='GET'){
    let user;
    try{user=await publicSession(request,{allowUnacceptedTerms:true,includeHomePreferences:true});}
    catch(error){
      if(error.status!==401||!readCookie(request,'rebur_waitlist_session'))throw error;
      await betaMember(database(),request);
      return json({user:null,waitlisted:true});
    }
    return json({privacy:user.privacy,homePreferences:user.home_preferences,user:{id:user.id,email:user.email,username:user.username,name:user.display_name,firstName:user.first_name,lastName:user.last_name,bio:user.bio||'',avatarId:user.avatar_id??null,avatarReview:user.avatar_review??null,privateAccount:!!user.private_account,allowCrawling:!!user.allow_crawling,allowReplies:user.allow_replies||'everyone',allowMentions:user.allow_mentions||'everyone',postAudience:user.post_audience||'everyone',twoStepEnabled:!!user.two_step_enabled,termsAccepted:!!user.terms_accepted_at&&user.terms_version===termsVersion}});
  }
  if(pathname==='/api/auth/logout'&&request.method==='POST'){
    const token=cookies(request)[cookieName],waiting=readCookie(request,'rebur_waitlist_session');
    if(token&&token.length<=128)await database()`update public_sessions set revoked_at=now() where token_hash=${tokenHash(token)} and revoked_at is null`;
    if(waiting&&waiting.length<=128)await database()`delete from beta_waitlist_sessions where token_hash=${digest(waiting)}`;
    const response=new Response(null,{status:204,headers:{'cache-control':'no-store'}});response.headers.append('set-cookie',cookie('',0));response.headers.append('set-cookie',betaCookie('rebur_waitlist_session','',0));return response;
  }
  const action=pathname==='/api/auth/verify'?'verify':pathname==='/api/auth/reset'?'reset':pathname==='/api/auth/email-change/confirm'?'email-change/confirm':null;
  if(action==='verify'&&['GET','POST'].includes(request.method)){
    try{assertAccountRegion();}
    catch(error){
      if(request.method==='GET'||(request.headers.get('content-type')||'').includes('application/x-www-form-urlencoded')){
        return accountActionPage({title:'Account access unavailable',description:error.message,status:error.status});
      }
      throw error;
    }
  }
  if(action&&request.method==='GET'){
    const token=url.searchParams.get('token')||'';
    if(!actionTokenPattern.test(token))return invalidActionLink(true);
    if(action==='email-change/confirm'){
      const [pending]=await database()`select target_email from email_action_tokens where token_hash=${tokenHash(token)} and purpose='change_email' and used_at is null and expires_at>now()`;
      if(!pending)return invalidActionLink(true);
      return accountActionPage({title:'Confirm your new email',description:'Confirm this address to update your Rebur account email. You will need to sign in again afterward.',action,token,accountEmail:pending.target_email,buttonLabel:'Confirm email'});
    }
    return action==='verify'?accountActionPage({
      title:'Verify your email',
      description:'Confirm your email to reserve your username and continue to Rebur.',
      action,token,buttonLabel:'Verify email',
    }):accountActionPage({
      title:'Reset your password',
      description:'Choose a new password of at least 12 characters.',
      action,token,buttonLabel:'Reset password',
    });
  }
  if(action&&request.method==='POST'){
    const browser=(request.headers.get('content-type')||'').includes('application/x-www-form-urlencoded');
    const data=browser?Object.fromEntries(new URLSearchParams(await request.text())):await input(request);
    const token=String(data.token||'');
    if(!actionTokenPattern.test(token))return browser?invalidActionLink(true):json({error:'Invalid or expired link.'},400);
    const kind=action==='verify'?'verify_email':action==='reset'?'reset_password':'change_email';
    const hash=tokenHash(token);
    let rows;
    const verifySessionToken=randomBytes(32).toString('base64url');
    if(kind==='verify_email'){
      const birthDateCutoff=regionalBirthDateCutoff();
      const sql=database();
      rows=await sql`
        with eligible as (
          select a.id from user_accounts a join email_action_tokens t on t.account_id=a.id
          where t.token_hash=${hash} and t.purpose=${kind} and t.used_at is null and t.expires_at>now()
            and a.email_verified_at is null and (${birthDateCutoff}::date is null or a.birth_date<=${birthDateCutoff}::date)
          for update of a
        ), consumed as (
          update email_action_tokens t set used_at=now() from eligible a
          where t.token_hash=${hash} and t.account_id=a.id and t.used_at is null and t.expires_at>now()
          returning t.account_id
        ), verified as (
          update user_accounts a set email_verified_at=now(),updated_at=now() from consumed c
          where a.id=c.account_id and a.email_verified_at is null
          returning a.id,a.username,a.status,a.beta_access,a.two_step_enabled
        ), invalidated as (
          update email_action_tokens t set used_at=now() from verified a
          where t.account_id=a.id and t.purpose='verify_email' and t.used_at is null and t.token_hash<>${hash}
          returning t.account_id
        ), session as (
          insert into public_sessions(token_hash,account_id,expires_at)
          select ${tokenHash(verifySessionToken)},id,now()+interval '30 days' from verified
          where status in ('active','warned') and beta_access='approved' and not two_step_enabled returning account_id
        )
        select id,beta_access,username,exists(select 1 from session) as signed_in from verified
      `;
      if(!rows.length&&birthDateCutoff){
        const [pending]=await sql`select a.birth_date::text birth_date from user_accounts a join email_action_tokens t on t.account_id=a.id
          where t.token_hash=${hash} and t.purpose=${kind} and t.used_at is null and t.expires_at>now() and a.email_verified_at is null`;
        if(pending){
          try{assertRegionalAccountAge(pending.birth_date);}
          catch(error){
            if(browser)return accountActionPage({title:'Account access unavailable',description:error.message,status:error.status});
            throw error;
          }
        }
      }
    }else if(kind==='change_email'){
      await rateLimit(request,'email-change-confirm',10);
      const sql=database();
      try{
        rows=await sql`with eligible as materialized (
            select a.id,a.email,t.target_email from user_accounts a join email_action_tokens t on t.account_id=a.id
            where t.token_hash=${hash} and t.purpose='change_email' and t.used_at is null and t.expires_at>now()
              and t.target_email is not null and a.status in ('active','warned') and a.beta_access='approved'
            for update of a,t
          ), consumed as (
            update email_action_tokens t set used_at=now() from eligible e
            where t.token_hash=${hash} and t.account_id=e.id and t.used_at is null and t.expires_at>now()
            returning t.account_id,t.target_email
          ), changed as (
            update user_accounts a set email=c.target_email,email_verified_at=now(),updated_at=now()
            from consumed c where a.id=c.account_id and a.email is distinct from c.target_email
            returning a.id,a.email
          ), revoked as (
            update public_sessions set revoked_at=now() where account_id in(select id from changed) and revoked_at is null
          ), codes as (
            update login_email_challenges set used_at=now() where account_id in(select id from changed) and used_at is null
          ), links as (
            update email_action_tokens set used_at=now() where account_id in(select id from changed) and used_at is null
          ) select changed.id,changed.email,eligible.email old_email from changed join eligible on eligible.id=changed.id`;
      }catch(error){
        if(error?.code==='23505')return json({error:'That email address has already been associated with another account. Request another address.'},409);
        throw error;
      }
      if(!rows.length)return invalidActionLink(browser);
      try{await sendMail(rows[0].old_email,'Your Rebur email was changed',`The email on your Rebur account was changed. If you did not make this change, reset your password immediately.`,`<p>The email on your Rebur account was changed.</p><p>If you did not make this change, reset your password immediately.</p>`);}
      catch{console.error('Account email-change notice could not be delivered.');}
      return accountActionPage({title:'Email updated',description:'Your email address is updated. Sign in again with the new address.',buttonLabel:'Continue to Rebur'});
    }else{
      const password=typeof data.password==='string'?data.password:'';
      if(password.length<12||password.length>128)return json({error:'Password length is invalid.'},400);
      await rateLimit(request,'password-reset-confirm',10);
      const sql=database();
      const tokenExists=await sql`select 1 from email_action_tokens where token_hash=${hash} and purpose=${kind} and used_at is null and expires_at>now()`;
      if(!tokenExists.length)return invalidActionLink(browser);
      const digest=await hashPassword(password);
      rows=await sql`
        with eligible as (
          select a.id from user_accounts a join email_action_tokens t on t.account_id=a.id
          where t.token_hash=${hash} and t.purpose=${kind} and t.used_at is null and t.expires_at>now()
          for update of a
        ), consumed as (
          update email_action_tokens t set used_at=now() from eligible a
          where t.token_hash=${hash} and t.account_id=a.id and t.used_at is null and t.expires_at>now()
          returning t.account_id
        ), updated as (
          update user_accounts a set password_hash=${digest},updated_at=now() from consumed c
          where a.id=c.account_id returning a.id
        ), revoked_public as (
          update public_sessions s set revoked_at=now() from updated a
          where s.account_id=a.id and s.revoked_at is null returning s.account_id
        ), revoked_admin as (
          update admin_sessions s set revoked_at=now() from updated a
          where s.subject='email_account:'||a.id::text and s.revoked_at is null returning s.subject
        ), revoked_waitlist as (
          delete from beta_waitlist_sessions s using updated a where s.account_id=a.id returning s.account_id
        ), invalidated_codes as (
          update login_email_challenges c set used_at=now() from updated a
          where c.account_id=a.id and c.used_at is null returning c.account_id
        ), invalidated_links as (
          update email_action_tokens t set used_at=now() from updated a
          where t.account_id=a.id and t.used_at is null and t.token_hash<>${hash} returning t.account_id
        )
        select id from updated
      `;
    }
    if(!rows.length)return invalidActionLink(browser);
    if(kind==='verify_email'){
      try{await qualifyReferral(database(),rows[0].id);}catch{console.error('Referral assessment is waiting to retry.');}
      if(rows[0].beta_access!=='approved'){
        const response=new Response(null,{status:303,headers:{location:origin()+'/?waitlist=1','cache-control':'no-store'}});
        for(const value of await issueWaitlistSession(database(),request,rows[0]))response.headers.append('set-cookie',value);
        response.headers.append('set-cookie',cookie('',0));return response;
      }
      const headers=new Headers({'location':`${origin()}/`,'cache-control':'no-store'});
      if(rows[0].signed_in){headers.append('set-cookie',cookie(verifySessionToken,30*24*60*60));headers.append('set-cookie',betaCookie('rebur_waitlist_session','',0));}
      return new Response(null,{status:303,headers});
    }
    return accountActionPage({
      title:'Password updated',
      description:'Your password was changed. Sign in with the new password.',
      buttonLabel:'Continue to Rebur',
    });
  }
  if(pathname==='/api/auth/password/forgot'&&request.method==='POST'){const data=await input(request);await verifyTurnstile(request,data.turnstileToken,'password_forgot');const identifier=emailKey(data.identifier??data.email).replace(/^@/,'');await rateLimit(request,identifier.slice(0,254)||'password-reset',4);mailConfig();const rows=await database()`select id,email from user_accounts where (lower(email)=${identifier} or lower(username)=${identifier}) and email_verified_at is not null limit 1`;if(rows.length){await rateLimit(request,`password-reset:${rows[0].id}`,4,{accountWide:true});try{await issueEmailToken(rows[0],'reset_password');}catch{}}return json({message:'If an account matches, a reset link is on its way to its verified email.'},202);}
  return json({error:'Not found'},404);
}
