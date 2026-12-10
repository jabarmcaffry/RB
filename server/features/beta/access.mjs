import {randomUUID} from 'node:crypto';
import {database} from '../../infrastructure/database.mjs';
import {adminSession} from '../admin/auth.mjs';
import {sendTransactionalEmail as sendMail} from '../notifications/email-delivery.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');

export async function handleBetaAccess(request,url,dependencies={}){
  const actor=await (dependencies.session||adminSession)(request,['admin']);
  const sql=dependencies.sql||database();
  if(url.pathname==='/api/admin/beta-waitlist'&&request.method==='GET'){
    const status=url.searchParams.get('status')==='approved'?'approved':'pending',q=(url.searchParams.get('q')||'').trim().slice(0,254),page=Number(url.searchParams.get('page')||0);
    if(!Number.isSafeInteger(page)||page<0||page>10000)return json({error:'Invalid waitlist page.'},400);
    const rows=await sql`select a.id,a.username,a.display_name name,a.email,a.email_verified_at,a.created_at,a.beta_access,a.beta_approved_at,a.status,(select count(*)::int from beta_referrals r join user_accounts b on b.id=r.referred_account_id where r.referrer_account_id=a.id and r.status='qualified' and b.email_verified_at is not null and b.status in ('active','warned')) referral_count from user_accounts a
      where beta_access=${status} and (${q}='' or position(lower(${q}) in lower(username))>0 or position(lower(${q}) in lower(coalesce(email,'')))>0)
      order by referral_count desc,created_at asc,id asc limit 101 offset ${page*100}`;
    const counts=await sql`select count(*) filter(where beta_access='pending')::int pending,count(*) filter(where beta_access='approved')::int approved from user_accounts`;
    return json({accounts:rows.slice(0,100),hasMore:rows.length>100,counts:counts[0]});
  }
  const match=url.pathname.match(/^\/api\/admin\/beta-waitlist\/([^/]+)\/(approve|revoke)$/);
  if(!match||request.method!=='POST')return json({error:'Not found'},404);
  const [,id,action]=match;
  if(!uuid.test(id))return json({error:'Choose a valid account.'},400);
  let input;try{input=await request.json();}catch{return json({error:'Expected a JSON request.'},400);}
  const reason=typeof input?.reason==='string'?input.reason.trim():'';
  if(!reason||reason.length>2000)return json({error:'Enter a reason up to 2,000 characters.'},400);
  const desired=action==='approve'?'approved':'pending';
  const rows=await sql`with prior as materialized (
      select id,beta_access,email,email_verified_at,status from user_accounts where id=${id} for update
    ), changed as (
      update user_accounts a set beta_access=${desired},beta_approved_at=case when ${desired}='approved' then now() else null end,updated_at=now()
      from prior p where a.id=p.id and p.beta_access<>${desired} and (${desired}='pending' or p.email_verified_at is not null and p.status in ('active','warned'))
      returning a.id,a.email,a.username,a.beta_access,p.beta_access previous_access
    ), revoked as (
      update public_sessions s set revoked_at=now() from changed c where s.account_id=c.id and ${desired}='pending' and s.revoked_at is null returning s.account_id
    ), challenges as (
      update login_email_challenges l set used_at=now() from changed c where l.account_id=c.id and l.audience='public' and l.used_at is null and ${desired}='pending' returning l.account_id
    ), logged as (
      insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,previous_value,new_value)
      select ${actor.subject},${action==='approve'?'beta_access_approved':'beta_access_revoked'},'user_account',c.id::text,${randomUUID()},${reason},jsonb_build_object('betaAccess',c.previous_access),jsonb_build_object('betaAccess',c.beta_access) from changed c returning id
    ) select c.id,c.email,c.username,c.beta_access from changed c join logged on true`;
  if(!rows.length){
    const [account]=await sql`select id,beta_access,email_verified_at,status from user_accounts where id=${id}`;
    if(!account)return json({error:'Account not found.'},404);
    if(account.beta_access===desired)return json({saved:true,message:desired==='approved'?'This account already has beta access.':'This account is already on the waitlist.'});
    return json({error:'Only verified accounts in good standing can be approved.'},409);
  }
  let notified=false;
  if(action==='approve'){
    const account=rows[0],origin=new URL(process.env.PUBLIC_APP_ORIGIN||'https://www.rebur.co').origin;
    try{await (dependencies.sendMail||sendMail)(account.email,'Your Rebur beta access is ready',`Your Rebur beta access for @${account.username} has been approved. Sign in with your username or email and password at ${origin}/. Rebur is in beta; thank you for helping us improve it.`,`<p>Your Rebur beta access for <strong>@${escape(account.username)}</strong> has been approved.</p><p><a href="${escape(origin)}/">Sign in to Rebur</a> with your username or email and password.</p><p>Rebur is in beta. Thank you for helping us improve it.</p>`);notified=true;}catch{console.error('Beta access notification could not be delivered.');}
  }
  return json({saved:true,notified,message:action==='revoke'?'Beta access removed. This account is back on the waitlist.':notified?'Beta access approved. An invitation email has been sent.':'Beta access approved. The invitation email could not be delivered; this person can still sign in.'});
}
