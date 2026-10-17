import { randomUUID } from 'node:crypto';
import { adminSession } from './admin-auth.mjs';
import { database } from './db.mjs';
import { healthR2, presignPrivateRead, quarantineBucket } from './storage.mjs';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
async function body(request) {
  if (Number(request.headers.get('content-length') || 0) > 16_384) throw Object.assign(new Error('Request body is too large'), { status: 413, code: 'payload_too_large' });
  let value;
  try { value = await request.json(); } catch { throw Object.assign(new Error('Expected a JSON request body'), { status: 400, code: 'invalid_json' }); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Object.assign(new Error('Expected a JSON object'), { status: 400, code: 'invalid_json' });
  return value;
}
const requiredText = (value, name, max = 1000) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw Object.assign(new Error(`${name} is required`), { status: 400, code: 'invalid_input' });
  return value.trim();
};
const roleMap = { queue: ['moderator', 'restricted_reviewer', 'admin'], child: ['restricted_reviewer', 'admin'], users: ['enforcement', 'admin'], reports: ['moderator', 'restricted_reviewer', 'admin'], audit: ['auditor', 'admin'], health: ['admin', 'auditor'] };
const roles = Object.values(roleMap).flat();

export async function handleAdminApi(request, url) {
  const path = url.pathname;
  if (path === '/api/admin/session' && request.method === 'GET') {
    const user = await adminSession(request);
    return json({ user });
  }
  const user = await adminSession(request, roles);
  const sql = database();
  if (path === '/api/admin/role-grants' && request.method === 'GET') {
    await adminSession(request,['admin']);
    const rows=await sql`select p.subject,p.email,p.active,g.id,g.role,g.granted_by,g.created_at,g.revoked_at from admin_principals p left join admin_role_grants g on g.subject=p.subject order by p.email,g.created_at desc`;
    return json({ grants:rows });
  }
  if (path === '/api/admin/role-grants' && request.method === 'POST') {
    const actor=await adminSession(request,['admin']);const input=await body(request);const subject=requiredText(input.subject,'OIDC subject',500);const grantRole=requiredText(input.role,'Role',40);const reason=requiredText(input.reason,'Reason',2000);
    if(!['moderator','restricted_reviewer','enforcement','auditor','admin'].includes(grantRole))return json({error:'Invalid admin role'},400);
    const rows=await sql`with granted as (insert into admin_role_grants(subject,role,granted_by) select p.subject,${grantRole},${actor.subject} from admin_principals p where p.subject=${subject} and p.active=true on conflict (subject,role) where revoked_at is null do nothing returning id,subject,role,granted_by,created_at), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${actor.subject},'role_granted','admin_role',g.subject,${randomUUID()},${reason},jsonb_build_object('role',g.role,'grantedBy',g.granted_by) from granted g returning id) select g.* from granted g join logged l on true`;
    if(!rows.length)return json({error:'Principal is not provisioned, inactive, or already has this role'},409);
    return json({grant:rows[0]},201);
  }
  const revokeGrant=path.match(/^\/api\/admin\/role-grants\/([0-9]+)$/);
  if(revokeGrant&&request.method==='DELETE'){
    const actor=await adminSession(request,['admin']);const input=await body(request);const reason=requiredText(input.reason,'Reason',2000);const rows=await sql`with target as materialized (select g.id,g.subject,g.role from admin_role_grants g where g.id=${Number(revokeGrant[1])} and g.revoked_at is null and (g.role<>'admin' or (select count(*) from admin_role_grants x join admin_principals p on p.subject=x.subject where x.role='admin' and x.revoked_at is null and p.active=true)>1) for update), revoked as (update admin_role_grants g set revoked_at=now() from target t where g.id=t.id returning g.id,g.subject,g.role), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,previous_value,new_value) select ${actor.subject},'role_revoked','admin_role',r.subject,${randomUUID()},${reason},jsonb_build_object('role',r.role,'active',true),jsonb_build_object('role',r.role,'active',false) from revoked r returning id) select r.* from revoked r join logged l on true`;
    if(!rows.length)return json({error:'Grant not found or cannot remove the last active administrator'},409);
    return json({revoked:rows[0]});
  }
  const previewMatch = path.match(/^\/api\/admin\/cases\/([0-9a-f-]+)\/preview$/i);
  if (previewMatch && request.method === 'GET') {
    const reviewer = await adminSession(request, roleMap.queue);
    const rows = await sql`select c.id,c.restricted,c.media_id,m.quarantine_key,m.content_type,m.state from moderation_cases c join media_assets m on m.id=c.media_id where c.id=${previewMatch[1]} and c.target_kind in ('image','video','upload') limit 1`;
    if (!rows.length) return json({ error: 'Media preview is not available' }, 404);
    if (rows[0].restricted) { await adminSession(request, roleMap.child); return json({ error: 'Sensitive case media is not available through the general preview route' }, 403); }
    if (!['uploaded','processing','held'].includes(rows[0].state)) return json({ error: 'Media is not in a reviewable state' }, 409);
    const previewUrl = await presignPrivateRead(quarantineBucket(), rows[0].quarantine_key);
    return json({ url: previewUrl, contentType: rows[0].content_type, expiresIn: 90 });
  }
  if (path === '/api/admin/overview' && request.method === 'GET') {
    const [counts, recent] = await Promise.all([
      sql`select (select count(*)::int from moderation_cases where status in ('pending','reviewing','escalated')) pending_cases, (select count(*)::int from moderation_cases where status in ('pending','reviewing','escalated') and target_kind in ('image','video','upload')) flagged_media, (select count(*)::int from grouped_reports where status in ('open','assigned','escalated')) open_reports, (select count(*)::int from detector_runs where required and state in ('pending','failed')) unresolved_checks, (select count(*)::int from enforcement_actions where created_at > now() - interval '30 days' and action in ('ban','suspend')) recent_enforcement, (select count(*)::int from job_outbox where state in ('retry','dead')) failed_jobs`,
      sql`select id, event_type, entity_type, entity_id, created_at from audit_events order by id desc limit 8`,
    ]);
    return json({ metrics: counts[0], recent: recent[0] });
  }
  if (path === '/api/admin/cases' && request.method === 'GET') {
    const restricted = url.searchParams.get('restricted') === 'true';
    if (restricted) await adminSession(request, roleMap.child);
    else await adminSession(request, roleMap.queue);
    const rows = await sql`select c.id, c.case_number, c.target_kind, c.target_id, c.account_id, c.media_id, c.source, c.reason_code, c.priority, c.status, c.outcome, c.publication_state, c.restricted, c.assigned_subject, c.reason, c.version, c.created_at, c.updated_at, case when not c.restricted then left(t.body,4000) else null end content_body, m.content_type media_type, m.byte_size media_bytes, coalesce((select jsonb_agg(jsonb_build_object('provider',d.provider,'state',d.state,'required',d.required,'summary',d.safe_summary,'resultCode',d.result_code,'completedAt',d.completed_at) order by d.created_at) from detector_runs d where d.case_id=c.id), '[]'::jsonb) detectors from moderation_cases c left join moderation_text_targets t on t.target_kind=c.target_kind and t.target_id=c.target_id left join media_assets m on m.id=c.media_id where c.restricted = ${restricted} and c.status <> 'resolved' order by case c.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, c.created_at asc limit 200`;
    return json({ cases: rows });
  }
  const caseMatch = path.match(/^\/api\/admin\/cases\/([0-9a-f-]+)\/(start|approve|reject|escalate)$/i);
  if (caseMatch && request.method === 'POST') {
    const [, id, action] = caseMatch;
    const input = await body(request);
    const reason = action === 'start' ? String(input.reason || 'Review started').trim() : requiredText(input.reason, 'Reason', 2000);
    const allowed = action === 'escalate' || action === 'reject' || action === 'approve' ? roleMap.queue : roleMap.queue;
    const reviewer = await adminSession(request, allowed);
    const restrictedCheck = await sql`select restricted from moderation_cases where id=${id} limit 1`;
    if (!restrictedCheck.length) return json({ error: 'Case not found' }, 404);
    if (restrictedCheck[0].restricted) await adminSession(request, roleMap.child);
    const status = action === 'start' ? 'reviewing' : action === 'escalate' ? 'escalated' : 'resolved';
    const outcome = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : action === 'escalate' ? 'escalated' : null;
    const publication = action === 'approve' ? 'published' : action === 'reject' ? 'removed' : 'held';
    const results = await sql`with prior as materialized (select id,target_kind,target_id,status,outcome,publication_state,restricted,media_id from moderation_cases c where c.id=${id} and c.status <> 'resolved' and (${action} <> 'start' or c.status='pending') and (${action} <> 'approve' or (not exists (select 1 from detector_runs d where d.case_id=c.id and d.required and d.state in ('pending','failed')) and ((c.restricted and exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='google_content_safety' and d.required and d.state in ('passed','flagged')) and (c.target_kind<>'video' or exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='csai_match' and d.required and d.state in ('passed','flagged')))) or (not c.restricted and exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='openai' and d.required and d.state in ('passed','flagged')) and (c.media_id is null or (exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='google_content_safety' and d.required and d.state in ('passed','flagged')) and exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='upload_processor' and d.required and d.state in ('passed','flagged')))))))) for update), updated as (update moderation_cases c set status=${status}, outcome=${outcome}, publication_state=${publication}, reason=${reason}, assigned_subject=coalesce(c.assigned_subject,${reviewer.subject}), version=version+1, updated_at=now(), resolved_at=case when ${status}='resolved' then now() else null end from prior p where c.id=p.id returning c.id,c.target_kind,c.target_id,c.status,c.outcome,c.publication_state,c.version,c.restricted,p.status previous_status,p.outcome previous_outcome,p.publication_state previous_publication_state), publication_sync as (update public_posts p set publication_state=case when u.outcome='approved' then 'published' else 'removed' end,published_at=case when u.outcome='approved' then coalesce(p.published_at,now()) else null end from updated u where p.id=u.target_id and u.target_kind='post' and u.outcome in ('approved','rejected') returning p.id), reply_publication_sync as (update public_replies r set publication_state=case when u.outcome='approved' then 'published' else 'removed' end,published_at=case when u.outcome='approved' then coalesce(r.published_at,now()) else null end from updated u where r.id=u.target_id and u.target_kind='reply' and u.outcome in ('approved','rejected') returning r.id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,previous_value,new_value,restricted_access) select ${reviewer.subject},${action},'moderation_case',u.id::text,${randomUUID()},${reason},jsonb_build_object('status',u.previous_status,'outcome',u.previous_outcome,'publicationState',u.previous_publication_state),jsonb_build_object('status',u.status,'outcome',u.outcome,'publicationState',u.publication_state,'version',u.version),u.restricted from updated u returning id) select u.id,u.status,u.outcome,u.publication_state,u.version from updated u join logged l on true`;
    if (!results.length) return json({ error: action === 'approve' ? 'Case is resolved, cannot be started, or required checks are pending/failed.' : 'Case is resolved or its status changed. Refresh the queue.' }, 409);
    return json({ case: results[0] });
  }
  if (path === '/api/admin/users' && request.method === 'GET') {
    await adminSession(request, roleMap.users);
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    const rows = await sql`select a.id,a.username,a.status,a.created_at,coalesce(jsonb_agg(jsonb_build_object('action',e.action,'reason',e.reason,'createdAt',e.created_at) order by e.created_at desc) filter (where e.id is not null),'[]'::jsonb) history from user_accounts a left join enforcement_actions e on e.account_id=a.id where ${q}='' or a.username ilike ${`%${q}%`} or a.id::text=${q} group by a.id order by a.created_at desc limit 100`;
    return json({ users: rows });
  }
  if (path === '/api/admin/appeals' && request.method === 'GET') {
    await adminSession(request, roleMap.users);
    const rows = await sql`select a.id,a.account_id,u.username,a.action_id,e.action enforcement_action,e.reason enforcement_reason,a.status,a.appeal_text,a.created_at from enforcement_appeals a join user_accounts u on u.id=a.account_id join enforcement_actions e on e.id=a.action_id where a.status in ('open','reviewing','escalated') order by a.created_at asc limit 100`;
    return json({ appeals:rows });
  }
  const appealMatch = path.match(/^\/api\/admin\/appeals\/([0-9a-f-]+)\/(uphold|reverse|escalate)$/i);
  if (appealMatch && request.method === 'POST') {
    const [,id,action] = appealMatch; const input=await body(request); const reason=requiredText(input.reason,'Decision reason',2000); const actor=await adminSession(request,roleMap.users);
    const status=action==='uphold'?'upheld':action==='reverse'?'reversed':'escalated';
    const rows=await sql`with prior as materialized (select a.id,a.status,a.action_id,a.account_id from enforcement_appeals a where a.id=${id} and a.status in ('open','reviewing','escalated') for update), changed as (update enforcement_appeals a set status=${status},reviewer_subject=${actor.subject},decision_reason=${reason},resolved_at=case when ${status}='escalated' then null else now() end from prior p where a.id=p.id returning a.id,a.status,p.status previous_status,p.action_id,p.account_id), reversed as (insert into enforcement_actions(account_id,case_id,action,reason,created_by) select c.account_id,e.case_id,'reverse',${reason},${actor.subject} from changed c join enforcement_actions e on e.id=c.action_id where ${action}='reverse' returning account_id), account_update as (update user_accounts u set status='active',updated_at=now() from reversed r where u.id=r.account_id returning u.id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,previous_value,new_value) select ${actor.subject},'appeal_decision','enforcement_appeal',c.id::text,${randomUUID()},${reason},jsonb_build_object('status',c.previous_status),jsonb_build_object('status',c.status) from changed c returning id) select c.id,c.status from changed c join logged l on true`;
    if (!rows.length) return json({error:'Appeal not found or already resolved.'},409);
    return json({appeal:rows[0]});
  }
  const enforcementMatch = path.match(/^\/api\/admin\/users\/([0-9a-f-]+)\/(warn|suspend|ban)$/i);
  if (enforcementMatch && request.method === 'POST') {
    const [, accountId, action] = enforcementMatch; const input = await body(request); const reason = requiredText(input.reason, 'Reason', 2000);
    const actor = await adminSession(request, roleMap.users);
    const results = await sql`with prior as materialized (select id,status from user_accounts where id=${accountId} and status <> 'banned' for update), changed as (update user_accounts a set status=${action === 'warn' ? 'warned' : action}, updated_at=now() from prior p where a.id=p.id returning a.id,a.status,p.status previous_status), action_row as (insert into enforcement_actions(account_id,action,reason,created_by) select id,${action},${reason},${actor.subject} from changed returning id,account_id,action,reason,created_at), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,previous_value,new_value) select ${actor.subject},${action},'user_account',c.id::text,${randomUUID()},${reason},jsonb_build_object('status',c.previous_status),jsonb_build_object('status',c.status,'action',${action}) from changed c returning id) select a.* from action_row a join logged l on true`;
    if (!results.length) return json({ error: 'Account not found or already banned.' }, 409);
    return json({ action: results[0] }, 201);
  }
  if (path === '/api/admin/reports' && request.method === 'GET') {
    await adminSession(request, roleMap.reports);
    const rows = await sql`select g.id,g.target_kind,g.target_id,g.category,g.status,g.assigned_subject,g.case_id,g.created_at,count(r.id)::int report_count,coalesce(jsonb_agg(jsonb_build_object('description',r.description,'createdAt',r.created_at) order by r.created_at) filter (where r.id is not null),'[]'::jsonb) reports from grouped_reports g left join user_reports r on r.group_id=g.id where g.status <> 'resolved' group by g.id order by g.created_at asc limit 200`;
    return json({ reports: rows });
  }
  const reportMatch = path.match(/^\/api\/admin\/reports\/([0-9a-f-]+)\/(assign|resolve|escalate)$/i);
  if (reportMatch && request.method === 'POST') {
    const [, id, action] = reportMatch; const input = await body(request); const reason = requiredText(input.reason, 'Resolution/assignment reason', 2000); const actor = await adminSession(request, roleMap.reports);
    const status = action === 'assign' ? 'assigned' : action === 'resolve' ? 'resolved' : 'escalated';
    const rows = await sql`with prior as materialized (select id,status,assigned_subject from grouped_reports where id=${id} and status <> 'resolved' for update), changed as (update grouped_reports g set status=${status},assigned_subject=case when ${action}='assign' then ${actor.subject} else coalesce(g.assigned_subject,${actor.subject}) end,resolution=${reason},updated_at=now() from prior p where g.id=p.id returning g.id,g.status,p.status previous_status), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,previous_value,new_value) select ${actor.subject},${action},'user_report',c.id::text,${randomUUID()},${reason},jsonb_build_object('status',c.previous_status),jsonb_build_object('status',c.status) from changed c returning id) select c.* from changed c join logged l on true`;
    if (!rows.length) return json({ error: 'Report not found or already resolved.' }, 409);
    return json({ report: rows[0] });
  }
  if (path === '/api/admin/audit' && request.method === 'GET') {
    await adminSession(request, roleMap.audit);
    const rows = await sql`select id,actor_subject,event_type,entity_type,entity_id,request_id,reason,previous_value,new_value,restricted_access,created_at from audit_events order by id desc limit 250`;
    return json({ events: rows });
  }
  if (path === '/api/admin/health' && request.method === 'GET') {
    await adminSession(request, roleMap.health);
    const [db, r2, jobs] = await Promise.all([import('./db.mjs').then(m => m.healthDatabase()), healthR2(), sql`select state,count(*)::int count from job_outbox group by state`]);
    const integrations = { openai:process.env.OPENAI_API_KEY?'configured':'not configured', google:'approval pending · adapter not connected', csai:'approval pending · adapter not connected', ffmpeg:process.env.FFMPEG_PATH||'worker PATH', notifications:'in-app · Neon-backed' };
    return json({ services: { database: db, storage: r2, jobs: jobs[0], integrations } });
  }
  if (path === '/api/admin/child-safety/cases' && request.method === 'GET') {
    const actor=await adminSession(request, roleMap.child);
    const rows = await sql`select c.id,c.case_number,c.target_kind,c.target_id,c.status,c.priority,c.reason_code,c.created_at,m.workflow,m.reporting_deadline,case when m.reporting_deadline<now() then 'overdue' when m.reporting_deadline<now()+interval '24 hours' then 'due_soon' when m.reporting_deadline is not null then 'scheduled' else 'unscheduled' end deadline_state,m.preservation_state,m.retention_until,m.external_reference from moderation_cases c left join restricted_case_metadata m on m.case_id=c.id where c.restricted=true and c.status <> 'resolved' order by m.reporting_deadline asc nulls last,c.created_at asc limit 100`;
    await sql`insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,new_value) values (${actor.subject},'restricted_queue_access','child_safety_queue','open',${randomUUID()},'Viewed restricted case metadata',true,jsonb_build_object('caseCount',${rows.length}))`;
    return json({ cases: rows });
  }
  if (path === '/api/admin/child-safety/cases' && request.method === 'POST') {
    const actor = await adminSession(request, roleMap.child); const input = await body(request); const reason = requiredText(input.reason, 'Reason', 2000);
    if(input.action==='register'){
      const targetKind=requiredText(input.targetKind,'Target type',20),targetId=requiredText(input.targetId,'Target ID',50),priority=input.priority||'normal',workflow=requiredText(input.workflow,'Workflow',80),reasonCode=requiredText(input.reasonCode,'Reason code',80),externalReference=typeof input.externalReference==='string'?input.externalReference.trim().slice(0,200):null;
      if(!['post','image','video','upload'].includes(targetKind)||! /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId)||!['low','normal','high','urgent'].includes(priority))return json({error:'Invalid restricted case reference.'},400);
      let deadline=null;if(input.reportingDeadline){deadline=new Date(input.reportingDeadline);if(!Number.isFinite(deadline.getTime()))return json({error:'Reporting deadline must be a valid date.'},400);deadline=deadline.toISOString();}
      const providers=targetKind==='video'?['google_content_safety','csai_match']:['google_content_safety'];
      const rows=await sql`with created as (insert into moderation_cases(target_kind,target_id,source,reason_code,priority,status,publication_state,restricted,assigned_subject,reason) select ${targetKind},${targetId},'restricted_intake',${reasonCode},${priority},'pending','held',true,${actor.subject},${reason} where (${targetKind}='post' and exists(select 1 from public_posts where id=${targetId})) or (${targetKind}<>'post' and exists(select 1 from media_assets where id=${targetId} and case when ${targetKind}='video' then content_type like 'video/%' when ${targetKind}='image' then content_type like 'image/%' else true end)) returning id,case_number,target_kind,target_id,status,priority,reason_code,created_at), metadata as (insert into restricted_case_metadata(case_id,workflow,reporting_deadline,preservation_state,external_reference) select id,${workflow},${deadline},'pending',${externalReference} from created returning case_id,workflow,reporting_deadline,preservation_state,external_reference), google as (insert into detector_runs(case_id,provider,state,required,result_code,safe_summary) select id,'google_content_safety','pending',true,'approval_pending','Awaiting approved Google integration' from created returning case_id), csai as (insert into detector_runs(case_id,provider,state,required,result_code,safe_summary) select id,'csai_match','pending',true,'approval_pending','Awaiting supported CSAI integration' from created where ${targetKind==='video'} returning case_id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,new_value) select ${actor.subject},'restricted_case_registered','moderation_case',c.id::text,${randomUUID()},${reason},true,jsonb_build_object('targetKind',c.target_kind,'priority',c.priority,'workflow',m.workflow,'deadline',m.reporting_deadline,'providers',${JSON.stringify(providers)}::jsonb) from created c join metadata m on m.case_id=c.id returning id) select c.* from created c join google g on g.case_id=c.id join logged l on true`;
      if(!rows.length)return json({error:'Target ID does not match an existing post or media asset.'},404);
      return json({case:rows[0]},201);
    }
    const caseId = requiredText(input.caseId, 'Case ID', 50); const status = requiredText(input.status, 'Status', 20);
    if (!['reviewing', 'escalated', 'resolved'].includes(status)) return json({ error: 'Invalid restricted case transition.' }, 400);
    if (status === 'resolved') {
      const safety = await sql`select c.id from moderation_cases c where c.id=${caseId} and c.restricted=true and exists(select 1 from restricted_case_metadata m where m.case_id=c.id and m.preservation_state in ('preserved','not_required')) and not exists(select 1 from detector_runs d where d.case_id=c.id and d.required and d.state in ('pending','failed')) and ((c.restricted and exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='google_content_safety' and d.required and d.state in ('passed','flagged')) and (c.target_kind<>'video' or exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='csai_match' and d.required and d.state in ('passed','flagged')))) or (not c.restricted and exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='openai' and d.required and d.state in ('passed','flagged')) and (c.media_id is null or (exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='google_content_safety' and d.required and d.state in ('passed','flagged')) and exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='upload_processor' and d.required and d.state in ('passed','flagged')))))) limit 1`;
      if (!safety.length) return json({ error: 'Required detector and evidence-preservation workflows must be complete before resolution.' }, 409);
    }
    const rows = await sql`with prior as materialized (select id,status from moderation_cases where id=${caseId} and restricted=true and status <> 'resolved' for update), changed as (update moderation_cases c set status=${status},reason=${reason},assigned_subject=coalesce(c.assigned_subject,${actor.subject}),updated_at=now(),resolved_at=case when ${status}='resolved' then now() else null end from prior p where c.id=p.id returning c.id,c.status,p.status previous_status), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,previous_value,new_value) select ${actor.subject},'restricted_case_status','moderation_case',c.id::text,${randomUUID()},${reason},true,jsonb_build_object('status',c.previous_status),jsonb_build_object('status',c.status) from changed c returning id) select c.* from changed c join logged l on true`;
    if (!rows.length) return json({ error: 'Restricted case not found or already resolved.' }, 409);
    return json({ case: rows[0] });
  }
  const restrictedMetadata = path.match(/^\/api\/admin\/child-safety\/cases\/([0-9a-f-]+)\/metadata$/i);
  if (restrictedMetadata && request.method === 'POST') {
    const actor = await adminSession(request, roleMap.child); const input = await body(request); const reason = requiredText(input.reason, 'Reason', 2000);
    const preservation = input.preservationState;
    if (!['pending','preserved','failed','released','not_required'].includes(preservation)) return json({ error:'Invalid evidence-preservation state' },400);
    const rows = await sql`with prior as materialized (select m.case_id,m.preservation_state,m.reporting_deadline from restricted_case_metadata m join moderation_cases c on c.id=m.case_id where m.case_id=${restrictedMetadata[1]} and c.restricted=true for update of m), changed as (update restricted_case_metadata m set preservation_state=${preservation},updated_at=now() from prior p where m.case_id=p.case_id returning m.case_id,m.preservation_state,m.reporting_deadline,p.preservation_state previous_state), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,previous_value,new_value) select ${actor.subject},'evidence_preservation_status','restricted_case',c.case_id::text,${randomUUID()},${reason},true,jsonb_build_object('preservationState',c.previous_state),jsonb_build_object('preservationState',c.preservation_state),true from changed c returning id) select c.* from changed c join logged l on true`;
    if (!rows.length) return json({ error:'Restricted case metadata was not found' },404);
    return json({ metadata:rows[0] });
  }
  return json({ error: 'Not found' }, 404);
}
