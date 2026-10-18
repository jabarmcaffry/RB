import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { database } from './db.mjs';
import { issueLoginCode, loginCodeHash, rateLimit, verifyAccountPassword } from './public-auth.mjs';

const cookieName='rebur_admin_session';
const hash=value=>createHash('sha256').update(value).digest();
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const input=async request=>{try{const value=await request.json();if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();return value;}catch{throw Object.assign(new Error('Expected a JSON request'),{status:400,code:'invalid_json'});}};
const domain=()=>String(process.env.ADMIN_EMAIL_DOMAIN||'rebur.co').trim().replace(/^@/,'').toLowerCase();
const companyEmail=email=>{const suffix=`@${domain()}`;return !!domain()&&String(email||'').trim().toLowerCase().endsWith(suffix);};
function origin(){const value=process.env.ADMIN_ORIGIN;if(!value)throw Object.assign(new Error('ADMIN_ORIGIN is required'),{status:503,code:'auth_unavailable'});return new URL(value).origin;}
function requireAdminHost(request){if(new URL(request.url).host.toLowerCase()!==new URL(origin()).host.toLowerCase())throw Object.assign(new Error('Admin API is only available on the configured admin host'),{status:404,code:'not_found'});}
function cookies(request){return Object.fromEntries((request.headers.get('cookie')||'').split(';').map(part=>part.trim().split(/=(.*)/s,2)).filter(([key,value])=>key&&value!==undefined).map(([key,value])=>[key,decodeURIComponent(value)]));}
function cookie(value,request,maxAge){const secure=new URL(origin()).protocol==='https:'?'; Secure':'';return `${cookieName}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;}
async function denied(request,subject,action,reason){try{await database()`insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) values (${subject},'access_denied','admin_api',${new URL(request.url).pathname},${randomBytes(16).toString('hex')},${reason},jsonb_build_object('method',${request.method}::text))`;}catch{/* Access stays denied if the audit store is unavailable. */}}

export async function beginLogin(request){
  requireAdminHost(request);
  if(request.method!=='POST')return json({error:'Use password sign-in to continue.'},405);
  const data=await input(request),email=String(data.email||'').trim().toLowerCase(),password=String(data.password||'');
  await rateLimit(request,`admin-login:${email||'unknown'}`,8);
  const rows=await database()`select id,email,password_hash,email_verified_at,status from user_accounts where lower(email)=${email} limit 1`;
  if(!rows.length||!await verifyAccountPassword(password,rows[0].password_hash))return json({error:'Email or password is incorrect.'},401);
  const account=rows[0];
  if(!account.email_verified_at)return json({error:'Verify your Rebur email before using Rebur Admin.'},403);
  if(account.status==='banned'||account.status==='suspended')return json({error:'This account is not allowed to sign in.'},403);
  if(!companyEmail(account.email))return json({error:`Use a verified @${domain()} email address for Rebur Admin.`,code:'company_email_required'},403);
  try{const challenge=await issueLoginCode({id:account.id,email:account.email});return json({challengeId:challenge.challengeId,resendAt:challenge.resendAt,email:account.email},202);}
  catch(error){return json({error:error.message||'Could not send an admin sign-in code.'},error.status||503);}
}

export async function resendAdminLoginCode(request){
  requireAdminHost(request);
  const data=await input(request),challengeId=String(data.challengeId||'');
  if(!/^[A-Za-z0-9_-]{40,60}$/.test(challengeId))return json({error:'Sign in again to request a new code.'},400);
  await rateLimit(request,`admin-resend:${challengeId}`,6);
  const records=await database()`select c.id,c.account_id,a.email from login_email_challenges c join user_accounts a on a.id=c.account_id where c.id=${challengeId} and c.used_at is null and c.expires_at>now() and c.resend_after<=now() and c.attempts<5 and a.status='active' and a.email_verified_at is not null limit 1`;
  if(!records.length||!companyEmail(records[0].email))return json({error:'Wait 60 seconds between code requests, or sign in again if the code expired.'},429);
  try{const result=await issueLoginCode({id:records[0].account_id,email:records[0].email},challengeId);return json({resendAt:result.resendAt});}
  catch(error){return json({error:error.message||'Could not resend the admin sign-in code.'},error.status||503);}
}

export async function verifyAdminLoginCode(request){
  requireAdminHost(request);
  const data=await input(request),challengeId=String(data.challengeId||''),code=String(data.code||'');
  if(!/^[A-Za-z0-9_-]{40,60}$/.test(challengeId)||!/^\d{6}$/.test(code))return json({error:'Enter the six-digit code we emailed you.'},400);
  await rateLimit(request,`admin-code:${challengeId}`,8);
  const challenges=await database()`update login_email_challenges set attempts=attempts+1 where id=${challengeId} and used_at is null and expires_at>now() and attempts<5 returning account_id,code_hash`;
  if(!challenges.length)return json({error:'That sign-in code expired or has too many attempts. Sign in again.'},401);
  const expected=loginCodeHash(challengeId,code),stored=challenges[0].code_hash;
  if(expected.length!==stored.length||!timingSafeEqual(expected,stored))return json({error:'That code is incorrect. Check your email and try again.'},401);
  const token=randomBytes(32).toString('base64url'),expiresAt=new Date(Date.now()+8*60*60_000),subject=`email_account:${challenges[0].account_id}`;
  let rows;
  try{
    rows=await database()`
      with consumed as (
        update login_email_challenges set used_at=now()
        where id=${challengeId} and account_id=${challenges[0].account_id} and used_at is null and expires_at>now() and code_hash=${expected}
        returning account_id
      ), account_row as (
        select a.id,a.email from consumed c join user_accounts a on a.id=c.account_id
        where a.status='active' and a.email_verified_at is not null and right(lower(a.email),length(${`@${domain()}`}::text))=${`@${domain()}`}::text
      ), principal as (
        insert into admin_principals(subject,email,active)
        select ${subject},a.email,true from account_row a
        on conflict(subject) do update set email=excluded.email,updated_at=now()
        where admin_principals.active=true and lower(admin_principals.email)=lower(excluded.email)
        returning subject,email
      ), granted as (
        insert into admin_role_grants(subject,role,granted_by)
        select subject,'admin',${`company_email:${domain()}`} from principal
        on conflict(subject,role) where revoked_at is null do nothing returning subject
      ), session as (
        insert into admin_sessions(token_hash,subject,expires_at)
        select ${hash(token)},subject,${expiresAt.toISOString()} from principal returning subject
      ), logged as (
        insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value)
        select subject,'admin_login','admin_session',${hash(token).toString('hex')},${randomUUID()},'Password sign-in with email verification code',jsonb_build_object('email',email)
        from principal returning id
      )
      select p.subject,p.email from principal p join session s on s.subject=p.subject join logged l on true`;
  }catch(error){if(error?.code==='23505')return json({error:'This company email is already linked to another Rebur Admin identity.'},403);throw error;}
  if(!rows.length)return json({error:'That sign-in code expired or is no longer valid for this account.'},401);
  const headers=new Headers({'cache-control':'no-store'});headers.append('set-cookie',cookie(token,request,8*60*60));
  return new Response(JSON.stringify({user:{subject:rows[0].subject,email:rows[0].email,roles:['admin']}}),{status:200,headers});
}

export async function adminSession(request,roles=[]){
  requireAdminHost(request);
  const token=cookies(request)[cookieName];
  if(!token||token.length>128){await denied(request,null,'session','No valid admin session cookie');throw Object.assign(new Error('Admin sign-in required'),{status:401,code:'unauthorized'});}
  const sql=database();
  const rows=await sql`select p.subject,p.email,coalesce(array_agg(g.role) filter(where g.role is not null),array[]::text[]) roles from admin_sessions s join admin_principals p on p.subject=s.subject left join admin_role_grants g on g.subject=p.subject and g.revoked_at is null where s.token_hash=${hash(token)} and s.revoked_at is null and s.expires_at>now() and p.active=true group by p.subject,p.email limit 1`;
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
