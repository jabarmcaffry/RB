import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {database} from '../../infrastructure/database.mjs';
import {publicSession} from './auth.mjs';
import {rateLimit} from '../../features/auth/rate-limit.mjs';
import {requireAuthOrigin} from '../../features/auth/request-security.mjs';
import {adminSession} from '../../features/admin/auth.mjs';
import {approvedBucket,deleteObject} from '../../infrastructure/object-storage.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const invalid=(message,status=400)=>Object.assign(new Error(message),{status,code:'invalid_support_request'});
const hash=value=>createHash('sha256').update(value).digest();
const cookieName='rebur_support_guest';
const categories=new Set(['help','account','privacy','legal','safety','intimate_image','other']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const text=(value,max,name)=>{if(typeof value!=='string'||!value.trim()||value.length>max)throw invalid(`${name} is required and must be ${max.toLocaleString('en-US')} characters or fewer.`);return value.trim();};
async function input(request){if(request.headers.get('content-type')?.split(';')[0]!=='application/json')throw invalid('Expected a JSON request.',415);try{const value=await request.json();if(!value||typeof value!=='object'||Array.isArray(value))throw 0;return value;}catch{throw invalid('Expected a JSON request.');}}
function guestToken(request){const value=(request.headers.get('cookie')||'').split(';').map(part=>part.trim()).find(part=>part.startsWith(cookieName+'='))?.slice(cookieName.length+1);return value&&/^[a-zA-Z0-9_-]{43}$/.test(value)?value:null;}
async function owner(request,session){
  let account=null;
  try{account=await session(request,{allowUnacceptedTerms:true,allowRestrictedRegion:true});}catch(error){if(error.status!==401)throw error;}
  const token=account?null:guestToken(request);
  return {accountId:account?.id??null,guestHash:token?hash(token):null,token};
}
async function tickets(sql,accountId,guestHash,max=100){
  return sql`select t.id,t.subject,t.category,t.status,t.created_at "createdAt",t.updated_at "updatedAt",t.response_due_at "responseDueAt",t.removal_notice "removalNotice",
    coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'sender',m.sender,'body',m.body,'createdAt',m.created_at) order by m.created_at,m.id) from support_messages m where m.ticket_id=t.id),'[]'::jsonb) messages
    from support_tickets t where (t.account_id=${accountId}::uuid and ${accountId}::uuid is not null)
      or (t.account_id is null and t.guest_key_hash=${guestHash} and ${guestHash}::bytea is not null)
    order by t.updated_at desc,t.id desc limit ${max}`;
}
export async function accountSupportExport(sql,accountId){return tickets(sql,accountId,null,null);}
export async function handlePublicSupport(request,url,dependencies={}){
  const origin=new URL(process.env.PUBLIC_APP_ORIGIN||'https://www.rebur.co').origin;
  if(url.host!==new URL(origin).host)throw invalid('Not found.',404);
  requireAuthOrigin(request,origin);
  const sql=dependencies.sql||database(),session=dependencies.session||publicSession,limit=dependencies.rateLimit||rateLimit;
  const actor=await owner(request,session),id=url.pathname.slice('/api/support'.length).replace(/^\//,'');
  if(request.method==='GET'&&!id){
    await limit(request,actor.accountId||'support-guest',120,{windowSeconds:60});
    return json({tickets:actor.accountId||actor.guestHash?await tickets(sql,actor.accountId,actor.guestHash):[]});
  }
  if(request.method!=='POST')return json({error:'Not found'},404);
  await limit(request,actor.accountId||'support-guest',id?30:8);
  const data=await input(request),body=text(data.message,4000,'Message');
  const messageId=String(data.messageId||randomUUID());if(!uuid.test(messageId))throw invalid('Invalid message ID.');
  if(id){
    if(!uuid.test(id))throw invalid('Request not found.',404);
    const prior=await sql`select m.body,m.sender,m.ticket_id,((t.account_id=${actor.accountId}::uuid and ${actor.accountId}::uuid is not null) or (t.account_id is null and t.guest_key_hash=${actor.guestHash} and ${actor.guestHash}::bytea is not null)) owned from support_messages m join support_tickets t on t.id=m.ticket_id where m.id=${messageId}`;
    if(prior.length){if(!prior[0].owned||prior[0].ticket_id!==id||prior[0].sender!=='user'||prior[0].body!==body)throw invalid('This message could not be confirmed.',409);return json({tickets:await tickets(sql,actor.accountId,actor.guestHash)});}
    const rows=await sql`with target as (
      update support_tickets set status='open',updated_at=now() where id=${id} and
        ((account_id=${actor.accountId}::uuid and ${actor.accountId}::uuid is not null) or (account_id is null and guest_key_hash=${actor.guestHash} and ${actor.guestHash}::bytea is not null)) returning id
    ), message as (insert into support_messages(id,ticket_id,sender,body) select ${messageId},id,'user',${body} from target on conflict(id) do nothing returning ticket_id), logged as (
      insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason)
      select ${actor.accountId},'support_follow_up','support_ticket',ticket_id::text,${randomUUID()},'In-app follow-up' from message returning id
    ) select target.id from target cross join logged`;
    if(!rows.length)throw invalid('Request not found.',404);
    return json({tickets:await tickets(sql,actor.accountId,actor.guestHash)});
  }
  const subject=text(data.subject,120,'Subject'),category=String(data.category||'help');
  if(!categories.has(category))throw invalid('Choose a valid request category.');
  let removalNotice=null;
  if(category==='intimate_image'){
    const notice=data.removalNotice;
    if(!notice||notice.goodFaith!==true||notice.authorized!==true)throw invalid('Confirm your good-faith statement and authority to request removal.');
    removalNotice={location:text(notice.location,2000,'Content location'),contact:text(notice.contact,254,'Contact information'),signature:text(notice.signature,200,'Electronic signature'),goodFaith:true,authorized:true};
  }
  const token=actor.accountId?null:actor.token||randomBytes(32).toString('base64url'),guestHash=token?hash(token):null;
  const ticketId=String(data.id||randomUUID());if(!uuid.test(ticketId))throw invalid('Invalid request ID.');
  const previous=await sql`select t.id,t.subject,t.category,t.removal_notice,((t.account_id=${actor.accountId}::uuid and ${actor.accountId}::uuid is not null) or (t.account_id is null and t.guest_key_hash=${actor.guestHash} and ${actor.guestHash}::bytea is not null)) owned,exists(select 1 from support_messages m where m.ticket_id=t.id and m.id=${messageId} and m.body=${body} and m.sender='user') same_message from support_tickets t where t.id=${ticketId}`;
  if(previous.length){const row=previous[0];if(!row.owned||!row.same_message||row.subject!==subject||row.category!==category||!!row.removal_notice!==!!removalNotice||Object.entries(removalNotice||{}).some(([key,value])=>row.removal_notice?.[key]!==value))throw invalid('This request could not be confirmed.',409);return json({ticketId,tickets:await tickets(sql,actor.accountId,actor.guestHash)});}
  await sql`with ticket as (
    insert into support_tickets(id,account_id,guest_key_hash,subject,category,removal_notice,response_due_at) values (${ticketId},${actor.accountId},${guestHash},${subject},${category},${removalNotice?JSON.stringify(removalNotice):null}::jsonb,case when ${!!removalNotice} then now()+interval '48 hours' else null end) returning id
  ), message as (insert into support_messages(id,ticket_id,sender,body) select ${messageId},id,'user',${body} from ticket returning ticket_id), logged as (
    insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value)
    select ${actor.accountId},'support_request_created','support_ticket',ticket_id::text,${randomUUID()},'In-app support request',jsonb_build_object('category',${category}::text) from message returning id
  ) select ticket.id from ticket cross join logged`;
  const response=json({ticketId,tickets:await tickets(sql,actor.accountId,guestHash)},201);
  if(token)response.headers.append('set-cookie',`${cookieName}=${token}; Path=/api/support; HttpOnly; SameSite=Lax; Max-Age=2592000${new URL(origin).protocol==='https:'?'; Secure':''}`);
  return response;
}
export async function handleAdminSupport(request,url,dependencies={}){
  const reviewer=await (dependencies.session||adminSession)(request,['admin']);
  const sql=dependencies.sql||database(),id=url.pathname.slice('/api/admin/support'.length).replace(/^\//,'');
  if(request.method==='GET'&&!id){
    const rows=await sql`select t.id,t.subject,t.category,t.status,t.created_at "createdAt",t.updated_at "updatedAt",a.username,t.response_due_at "responseDueAt",t.removal_notice "removalNotice",
      coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'sender',m.sender,'body',m.body,'createdAt',m.created_at) order by m.created_at,m.id) from support_messages m where m.ticket_id=t.id),'[]'::jsonb) messages
      from support_tickets t left join user_accounts a on a.id=t.account_id order by (t.status='closed'),(t.category='intimate_image') desc,t.response_due_at asc nulls last,t.updated_at desc limit 200`;
    return json({tickets:rows});
  }
  if(request.method!=='POST'||!uuid.test(id))return json({error:'Not found'},404);
  const data=await input(request),body=data.message===undefined?null:text(data.message,4000,'Message'),status=data.status??(body?'waiting':null);
  if(data.action==='remove_intimate_image'){
    if(data.validRequestConfirmed!==true||!uuid.test(String(data.contentId||'')))throw invalid('Confirm the request is valid and identify its post or media ID.');
    const [ticket]=await sql`select id from support_tickets where id=${id} and category='intimate_image' and removal_notice is not null`;
    if(!ticket)throw invalid('Removal request not found.',404);
    const media=await sql`select distinct m.id,m.sha256,m.approved_key,m.poster_key from media_assets m
      where m.id=${data.contentId}::uuid or m.id in(select pm.media_id from public_post_media pm where pm.post_id=${data.contentId}::uuid)
      or m.sha256 in(select original.sha256 from media_assets original where original.id=${data.contentId}::uuid
        or original.id in(select pm.media_id from public_post_media pm where pm.post_id=${data.contentId}::uuid))`;
    if(!media.length)throw invalid('No matching media found. Check the content location before confirming.',404);
    const ids=media.map(item=>item.id);
    await sql`with blocked as (insert into prohibited_media_hashes(sha256,ticket_id) select distinct sha256,${id}::uuid from media_assets where id=any(${ids}::uuid[]) and sha256 is not null on conflict do nothing returning sha256),
      removed_posts as (update public_posts set publication_state='removed',published_at=null where id in(select pm.post_id from public_post_media pm where pm.media_id=any(${ids}::uuid[])) returning id),
      removed_media as (update media_assets set state='rejected',updated_at=now() where id=any(${ids}::uuid[]) returning id),
      closed_cases as (update moderation_cases set status='resolved',outcome='rejected',publication_state='removed',reason='Validated intimate-image removal request',resolved_at=now(),updated_at=now(),version=version+1
        where not restricted and (media_id=any(${ids}::uuid[]) or target_kind='post' and target_id in(select id from removed_posts)) returning id),
      logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value)
        values (${reviewer.subject},'intimate_image_removed','support_ticket',${id},${randomUUID()},'Validated removal request and known identical-copy search',jsonb_build_object('mediaCount',${media.length}::int,'postCount',(select count(*) from removed_posts))) returning id)
      select id from logged`;
    const remove=dependencies.removeMediaCopies|| (async(...keys)=>{for(const key of keys.filter(Boolean))await deleteObject(approvedBucket(),key);});
    for(const item of media)await remove(item.approved_key,item.poster_key);
    const response=`We removed the identified material and checked for known identical copies. Reference: ${id}.`;
    await sql`with ticket as (update support_tickets set status='closed',updated_at=now() where id=${id} returning id)
      insert into support_messages(ticket_id,sender,admin_subject,body) select id,'admin',${reviewer.subject},${response} from ticket`;
    return json({saved:true,removedMedia:media.length});
  }
  if(status==='closed'&&!body){const [ticket]=await sql`select category from support_tickets where id=${id}`;if(ticket?.category==='intimate_image')throw invalid('Explain the decision in a response before closing this removal request.');}
  if(!['open','waiting','closed'].includes(status))throw invalid('Choose a valid request status.');
  const rows=await sql`with target as (update support_tickets set status=${status},updated_at=now() where id=${id} returning id),
    message as (insert into support_messages(ticket_id,sender,admin_subject,body) select id,'admin',${reviewer.subject},${body} from target where ${body}::text is not null returning id),
    logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value)
      select ${reviewer.subject},'support_request_updated','support_ticket',id::text,${randomUUID()},'In-app support response',jsonb_build_object('status',${status}::text,'replied',${!!body}::boolean) from target returning id)
    select target.id from target cross join logged`;
  if(!rows.length)throw invalid('Request not found.',404);
  return json({saved:true});
}
