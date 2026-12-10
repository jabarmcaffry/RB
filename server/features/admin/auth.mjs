import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { database } from '../../infrastructure/database.mjs';
import {issueLoginCode,loginCodeError,loginCodeHash} from '../auth/email-codes.mjs';
import {rateLimit} from '../auth/rate-limit.mjs';
import {requireAuthOrigin} from '../auth/request-security.mjs';
import {verifyAccountPassword} from '../auth/passwords.mjs';
import {verifyTurnstile} from '../../infrastructure/challenge-verification.mjs';

const cookieName='rebur_admin_session';
const hash=value=>createHash('sha256').update(value).digest();
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const input=async request=>{if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Object.assign(new Error('Expected a JSON request'),{status:415,code:'invalid_content_type'});try{const value=await request.json();if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();return value;}catch{throw Object.assign(new Error('Expected a JSON request'),{status:400,code:'invalid_json'});}};
const domain=()=>String(process.env.ADMIN_EMAIL_DOMAIN||'rebur.co').trim().replace(/^@/,'').toLowerCase();
const companyEmail=email=>{const suffix=`@${domain()}`;return !!domain()&&String(email||'').trim().toLowerCase().endsWith(suffix);};
function origin(){const value=process.env.ADMIN_ORIGIN;if(!value)throw Object.assign(new Error('ADMIN_ORIGIN is required'),{status:503,code:'auth_unavailable'});return new URL(value).origin;}
function requireAdminHost(request){
  const trustedOrigin=origin();
  if(new URL(request.url).host.toLowerCase()!==new URL(trustedOrigin).host.toLowerCase())throw Object.assign(new Error('Admin API is only available on the configured admin host'),{status:404,code:'not_found'});
  requireAuthOrigin(request,trustedOrigin);
}
function cookies(request){return Object.fromEntries((request.headers.get('cookie')||'').split(';').map(part=>part.trim().split(/=(.*)/s,2)).filter(([key,value])=>key&&value!==undefined).map(([key,value])=>[key,decodeURIComponent(value)]));}
function cookie(value,request,maxAge){const secure=new URL(origin()).protocol==='https:'?'; Secure':'';return `${cookieName}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;}
async function denied(request,subject,action,reason){try{await database()`insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) values (${subject},'access_denied','admin_api',${new URL(request.url).pathname},${randomBytes(16).toString('hex')},${reason},jsonb_build_object('method',${request.method}::text))`;}catch{/* Access stays denied if the audit store is unavailable. */}}

export async function beginLogin(request){
  requireAdminHost(request);
  if(request.method!=='POST')return json({error:'Use password sign-in to continue.'},405);
  const data=await input(request);await verifyTurnstile(request,data.turnstileToken,'admin_login');const email=String(data.email||'').trim().toLowerCase(),password=typeof data.password==='string'?data.password:'';
  await rateLimit(request,`admin-login:${email||'unknown'}`,8);
  const rows=await database()`select id,email,password_hash,email_verified_at,status from user_accounts where lower(email)=${email} limit 1`;
  if(!rows.length||!password||password.length>128||!await verifyAccountPassword(password,rows[0].password_hash))return json({error:'Email or password is incorrect.'},401);
  const account=rows[0];
  if(!account.email_verified_at)return json({error:'Verify your Rebur email before using Rebur Admin.'},403);
  if(account.status!=='active')return json({error:'This account is not allowed to sign in to Rebur Admin.'},403);
  if(!companyEmail(account.email))return json({error:`Use a verified @${domain()} email address for Rebur Admin.`,code:'company_email_required'},403);
  try{const challenge=await issueLoginCode(account,'admin');return json({challengeId:challenge.challengeId,resendAt:challenge.resendAt,email:account.email},202);}
  catch(error){return loginCodeError(error);}
}

export async function resendAdminLoginCode(request){
  requireAdminHost(request);
  const data=await input(request);await verifyTurnstile(request,data.turnstileToken,'admin_login_resend');const challengeId=String(data.challengeId||'');
  if(!/^[A-Za-z0-9_-]{40,60}$/.test(challengeId))return json({error:'Sign in again to request a new code.'},400);
  await rateLimit(request,`admin-resend:${challengeId}`,6);
  const [account]=await database()`select a.id,a.email from login_email_challenges c join user_accounts a on a.id=c.account_id where c.id=${challengeId} and c.audience='admin' and c.used_at is null and c.expires_at>now() and c.resend_after<=now() and c.attempts<5 and a.status='active' and a.email_verified_at is not null limit 1`;
  if(!account||!companyEmail(account.email))return json({error:'Wait before requesting another code, or sign in again if it expired.'},429);
  try{const {resendAt}=await issueLoginCode(account,'admin',challengeId);return json({resendAt});}
  catch(error){return loginCodeError(error);}
}

export async function verifyAdminLoginCode(request){
  requireAdminHost(request);
  const data=await input(request);await verifyTurnstile(request,data.turnstileToken,'admin_login_verify');const challengeId=String(data.challengeId||''),code=String(data.code||'');
  if(!/^[A-Za-z0-9_-]{40,60}$/.test(challengeId)||!/^\d{6}$/.test(code))return json({error:'Enter the six-digit code we emailed you.'},400);
  await rateLimit(request,`admin-code:${challengeId}`,8);
  const challenges=await database()`update login_email_challenges set attempts=attempts+1 where id=${challengeId} and audience='admin' and used_at is null and expires_at>now() and attempts<5 returning account_id,code_hash`;
  if(!challenges.length)return json({error:'That sign-in code expired or has too many attempts. Sign in again.'},401);
  const expected=loginCodeHash(challengeId,code),stored=challenges[0].code_hash;
  if(expected.length!==stored.length||!timingSafeEqual(expected,stored))return json({error:'That code is incorrect. Check your email and try again.'},401);
  const token=randomBytes(32).toString('base64url'),expiresAt=new Date(Date.now()+8*60*60_000),subject=`email_account:${challenges[0].account_id}`;
  let rows;
  try{
    rows=await database()`
      with eligible as (
        select id,email from user_accounts
        where id=${challenges[0].account_id} and status='active' and email_verified_at is not null
          and right(lower(email),length(${`@${domain()}`}::text))=${`@${domain()}`}::text
        for update
      ), consumed as (
        update login_email_challenges c set used_at=now() from eligible a
        where c.id=${challengeId} and c.account_id=a.id and c.audience='admin'
          and c.used_at is null and c.expires_at>now() and c.code_hash=${expected}
        returning c.account_id
      ), principal as (
        insert into admin_principals(subject,email,active)
        select ${subject},a.email,true from eligible a join consumed c on c.account_id=a.id
        on conflict(subject) do update set email=excluded.email,updated_at=now()
        where admin_principals.active=true and lower(admin_principals.email)=lower(excluded.email)
        returning subject,email
      ), granted as (
        insert into admin_role_grants(subject,role,granted_by)
        select p.subject,'admin',${`company_email:${domain()}`} from principal p
        where not exists(select 1 from admin_role_grants g where g.subject=p.subject)
        on conflict(subject,role) where revoked_at is null do nothing returning subject,role
      ), roles as (
        select g.subject,g.role from admin_role_grants g join principal p on p.subject=g.subject
        where g.revoked_at is null
        union all select subject,role from granted
      ), session as (
        insert into admin_sessions(token_hash,subject,expires_at)
        select ${hash(token)},p.subject,${expiresAt.toISOString()} from principal p
        where exists(select 1 from roles r where r.subject=p.subject) returning subject
      ), logged as (
        insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value)
        select p.subject,'admin_login','admin_session',${hash(token).toString('hex')},${randomUUID()},'Password sign-in with email verification code',jsonb_build_object('email',p.email)
        from principal p join session s on s.subject=p.subject returning id
      )
      select p.subject,p.email,array_agg(r.role order by r.role) roles from principal p
      join session s on s.subject=p.subject join roles r on r.subject=p.subject join logged l on true
      group by p.subject,p.email`;
  }catch(error){if(error?.code==='23505')return json({error:'This company email is already linked to another Rebur Admin identity.'},403);throw error;}
  if(!rows.length)return json({error:'That sign-in code expired or is no longer valid for this account.'},401);
  const headers=new Headers({'cache-control':'no-store'});headers.append('set-cookie',cookie(token,request,8*60*60));
  return new Response(JSON.stringify({user:{subject:rows[0].subject,email:rows[0].email,roles:rows[0].roles}}),{status:200,headers});
}

export async function adminSession(request,roles=[]){
  requireAdminHost(request);
  const token=cookies(request)[cookieName];
  if(!token||token.length>128){await denied(request,null,'session','No valid admin session cookie');throw Object.assign(new Error('Admin sign-in required'),{status:401,code:'unauthorized'});}
  const sql=database();
  const rows=await sql`
    select p.subject,p.email,coalesce(array_agg(g.role) filter(where g.role is not null),array[]::text[]) roles
    from admin_sessions s join admin_principals p on p.subject=s.subject
    left join admin_role_grants g on g.subject=p.subject and g.revoked_at is null
    where s.token_hash=${hash(token)} and s.revoked_at is null and s.expires_at>now() and p.active=true
      and (not starts_with(p.subject,'email_account:') or exists (
        select 1 from user_accounts a
        where a.id=case when substring(p.subject from 15) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then substring(p.subject from 15)::uuid end
          and a.status='active' and a.email_verified_at is not null and lower(a.email)=lower(p.email)
      ))
    group by p.subject,p.email limit 1
  `;
  if(!rows.length){await denied(request,null,'session','Expired, revoked, or unknown admin session');throw Object.assign(new Error('Admin session expired'),{status:401,code:'unauthorized'});}
  const user={subject:rows[0].subject,email:rows[0].email,roles:rows[0].roles};
  if(!user.roles.length){await denied(request,user.subject,'role','No active role grant');throw Object.assign(new Error('This account has no active Rebur Admin role'),{status:403,code:'forbidden'});}
  if(roles.length&&!roles.some(role=>user.roles.includes(role))){await denied(request,user.subject,'role','Insufficient role for requested action');throw Object.assign(new Error('This action is not allowed for your admin role'),{status:403,code:'forbidden'});}
  await sql`update admin_sessions set last_seen_at=now() where token_hash=${hash(token)}`;
  return user;
}

export async function endSession(request){
  requireAdminHost(request);
  const token=cookies(request)[cookieName];
  if(token&&token.length<=128)await database()`with revoked as (update admin_sessions set revoked_at=now() where token_hash=${hash(token)} and revoked_at is null returning subject), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select subject,'admin_logout','admin_session',${hash(token).toString('hex')},${randomUUID()},'Admin signed out','{"revoked":true}'::jsonb from revoked returning id) select id from logged`;
  const headers=new Headers({'cache-control':'no-store'});headers.append('set-cookie',cookie('',request,0));return new Response(null,{status:204,headers});
}
