import { createHash, randomUUID } from 'node:crypto';
import { adminSession } from './admin-auth.mjs';
import { database } from './db.mjs';
import { moderateTextAndImages } from './detectors.mjs';
import { healthR2, presignPrivateRead, quarantineBucket, approvedBucket, restrictedEvidenceBucket, readQuarantinedObject, storeApprovedObject, storeRestrictedEvidenceObject, headRestrictedEvidenceObject, deleteObject } from './storage.mjs';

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

async function preserveRestrictedMedia(sql,caseId){
  const bucket=restrictedEvidenceBucket();
  const report=await sql`select report_submitted_at,ncmec_report_id,report_submission_method,report_submission_record from restricted_case_metadata where case_id=${caseId} and reporting_status='submitted' limit 1`;
  if(!report.length)throw Object.assign(new Error('Record a completed CyberTipline submission before preserving report contents.'),{status:409,code:'report_submission_required'});
  if(!report[0].report_submission_record)throw Object.assign(new Error('Add the non-media report details as submitted to NCMEC before preserving the case.'),{status:409,code:'report_record_required'});
  const reportAgeDays=Math.max(0,Math.ceil((Date.now()-new Date(report[0].report_submitted_at).getTime())/(24*60*60*1000))),configuredRetentionDays=Number(process.env.R2_EVIDENCE_RETENTION_DAYS);
  if(configuredRetentionDays<365+reportAgeDays)throw Object.assign(new Error(`The configured R2 lock is too short for this report age. Set the verified lock to at least ${365+reportAgeDays} days before preserving.`),{status:409,code:'evidence_retention_window_exceeded'});
  const media=await sql`select distinct a.id,a.quarantine_key,a.content_type,a.byte_size,a.sha256,a.sha256_verified_at from moderation_cases c join media_assets a on a.id=coalesce(c.media_id,case when c.target_kind in ('image','video','upload') then c.target_id::uuid end) where c.id=${caseId} and c.restricted=true union select distinct a.id,a.quarantine_key,a.content_type,a.byte_size,a.sha256,a.sha256_verified_at from moderation_cases c join public_post_media pm on c.target_kind='post' and pm.post_id=c.target_id join media_assets a on a.id=pm.media_id where c.id=${caseId} and c.restricted=true`;
  const contexts=await sql`select p.id,p.account_id,p.body,p.quoted_post_id,p.created_at from moderation_cases c join public_posts p on c.target_kind='post' and p.id=c.target_id where c.id=${caseId} and c.restricted=true`;
  if(!media.length&&!contexts.length)throw Object.assign(new Error('No source content is available to preserve for this case. Keep the case open and escalate.'),{status:409,code:'evidence_source_missing'});
  const manifest=[];
  for(const item of media){
    const priorHash=item.sha256?Buffer.from(item.sha256).toString('hex'):null;const object=await readQuarantinedObject(item.quarantine_key);const bytes=await object.Body.transformToByteArray();const actual=createHash('sha256').update(bytes).digest('hex');
    if(bytes.byteLength!==Number(item.byte_size)||(item.sha256_verified_at&&actual!==priorHash))throw Object.assign(new Error(`Source integrity verification failed for media ${item.id}.`),{status:409,code:'evidence_integrity_failed'});await sql`update media_assets set sha256=decode(${actual},'hex'),sha256_verified_at=now(),updated_at=now() where id=${item.id}`;
    const key=`cases/${caseId}/${item.id}/${actual}`;let stored=false;
    try{const prior=await headRestrictedEvidenceObject(key);if(Number(prior.ContentLength)!==bytes.byteLength||prior.Metadata?.['source-sha256']!==actual)throw Object.assign(new Error('Existing restricted evidence object failed integrity verification.'),{status:409,code:'evidence_integrity_failed'});}
    catch(error){if(error?.status===409)throw error;if(!['NotFound','NoSuchKey','404'].includes(error?.name)&&error?.$metadata?.httpStatusCode!==404)throw error;await storeRestrictedEvidenceObject(key,bytes,item.content_type,bytes.byteLength,actual,caseId);const verified=await headRestrictedEvidenceObject(key);if(Number(verified.ContentLength)!==bytes.byteLength||verified.Metadata?.['source-sha256']!==actual)throw Object.assign(new Error('Restricted evidence copy could not be verified.'),{status:503,code:'evidence_copy_verification_failed'});stored=true;}
    manifest.push({mediaId:item.id,sha256:actual,contentType:item.content_type,byteSize:bytes.byteLength,bucket,key,verifiedAt:new Date().toISOString(),created:stored});
  }
  for(const item of contexts){
    const source=Buffer.from(JSON.stringify({postId:item.id,accountId:item.account_id,text:item.body,quotedPostId:item.quoted_post_id,createdAt:item.created_at}),'utf8');const digest=createHash('sha256').update(source).digest('hex');const key=`cases/${caseId}/context/${digest}.json`;let stored=false;
    try{const prior=await headRestrictedEvidenceObject(key);if(Number(prior.ContentLength)!==source.byteLength||prior.Metadata?.['source-sha256']!==digest)throw Object.assign(new Error('Existing restricted context copy failed integrity verification.'),{status:409,code:'evidence_integrity_failed'});}
    catch(error){if(error?.status===409)throw error;if(!['NotFound','NoSuchKey','404'].includes(error?.name)&&error?.$metadata?.httpStatusCode!==404)throw error;await storeRestrictedEvidenceObject(key,source,'application/json; charset=utf-8',source.byteLength,digest,caseId);const verified=await headRestrictedEvidenceObject(key);if(Number(verified.ContentLength)!==source.byteLength||verified.Metadata?.['source-sha256']!==digest)throw Object.assign(new Error('Restricted context copy could not be verified.'),{status:503,code:'evidence_copy_verification_failed'});stored=true;}
    manifest.push({postId:item.id,sha256:digest,contentType:'application/json; charset=utf-8',byteSize:source.byteLength,bucket,key,verifiedAt:new Date().toISOString(),created:stored});
  }
  const reportSource=Buffer.from(JSON.stringify({reportId:report[0].ncmec_report_id,submissionMethod:report[0].report_submission_method,submittedAt:report[0].report_submitted_at,nonMediaSubmissionRecord:report[0].report_submission_record}),'utf8');const reportDigest=createHash('sha256').update(reportSource).digest('hex');const reportKey=`cases/${caseId}/report/${reportDigest}.json`;let reportStored=false;
  try{const prior=await headRestrictedEvidenceObject(reportKey);if(Number(prior.ContentLength)!==reportSource.byteLength||prior.Metadata?.['source-sha256']!==reportDigest)throw Object.assign(new Error('Existing restricted report record failed integrity verification.'),{status:409,code:'evidence_integrity_failed'});}
  catch(error){if(error?.status===409)throw error;if(!['NotFound','NoSuchKey','404'].includes(error?.name)&&error?.$metadata?.httpStatusCode!==404)throw error;await storeRestrictedEvidenceObject(reportKey,reportSource,'application/json; charset=utf-8',reportSource.byteLength,reportDigest,caseId);const verified=await headRestrictedEvidenceObject(reportKey);if(Number(verified.ContentLength)!==reportSource.byteLength||verified.Metadata?.['source-sha256']!==reportDigest)throw Object.assign(new Error('Restricted report record copy could not be verified.'),{status:503,code:'evidence_copy_verification_failed'});reportStored=true;}
  manifest.push({recordType:'ncmec_report_submission',sha256:reportDigest,contentType:'application/json; charset=utf-8',byteSize:reportSource.byteLength,bucket,key:reportKey,verifiedAt:new Date().toISOString(),created:reportStored});
  return manifest;
}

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
    const rows = await sql`select c.id,c.restricted,c.media_id,m.quarantine_key,m.derivative_key,m.content_type,m.state from moderation_cases c join media_assets m on m.id=c.media_id where c.id=${previewMatch[1]} and c.target_kind in ('image','video','upload') limit 1`;
    if (!rows.length) return json({ error: 'Media preview is not available' }, 404);
    if (rows[0].restricted) { await adminSession(request, roleMap.child); return json({ error: 'Sensitive case media is not available through the general preview route' }, 403); }
    if (!['uploaded','processing','held'].includes(rows[0].state)) return json({ error: 'Media is not in a reviewable state' }, 409);
    const previewUrl = await presignPrivateRead(quarantineBucket(), rows[0].derivative_key||rows[0].quarantine_key);
    return json({ url: previewUrl, contentType: rows[0].derivative_key?'video/mp4':rows[0].content_type, expiresIn: 90 });
  }
  if (path === '/api/admin/overview' && request.method === 'GET') {
    const [counts, recent] = await Promise.all([
      sql`select (select count(*)::int from moderation_cases where status in ('pending','reviewing','escalated')) pending_cases, (select count(*)::int from moderation_cases where status in ('pending','reviewing','escalated') and target_kind in ('image','video','upload')) flagged_media, (select count(*)::int from grouped_reports where status in ('open','assigned','escalated')) open_reports, (select count(*)::int from detector_runs where required and state in ('pending','failed')) unresolved_checks, (select count(*)::int from enforcement_actions where created_at > now() - interval '30 days' and action in ('ban','suspend')) recent_enforcement, (select count(*)::int from job_outbox where state in ('retry','dead')) failed_jobs`,
      sql`select id, event_type, entity_type, entity_id, created_at from audit_events where restricted_access=false order by id desc limit 8`,
    ]);
    return json({ metrics: counts[0], recent: recent[0] });
  }
  if(path==='/api/admin/posts'&&request.method==='GET'){
    await adminSession(request,roleMap.queue);const q=(url.searchParams.get('q')||'').trim().slice(0,100);
    const rows=await sql`select p.id,p.account_id,a.username,left(p.body,600) body,p.quoted_post_id,p.created_at,p.published_at,count(pm.media_id)::int media_count from public_posts p join user_accounts a on a.id=p.account_id left join public_post_media pm on pm.post_id=p.id where p.publication_state='published' and (${q}='' or p.id::text=${q} or a.username ilike ${'%'+q+'%'} or p.body ilike ${'%'+q+'%'}) group by p.id,a.username order by p.published_at desc limit 100`;
    return json({posts:rows});
  }
  const removePost=path.match(/^\/api\/admin\/posts\/([0-9a-f-]+)\/remove$/i);
  if(removePost&&request.method==='POST'){
    const actor=await adminSession(request,roleMap.queue);const input=await body(request);const reason=requiredText(input.reason,'Removal reason',2000);const postId=removePost[1];
    const rows=await sql`with target as materialized(select p.id,p.publication_state from public_posts p where p.id=${postId} and p.publication_state='published' for update), removed as (update public_posts p set publication_state='removed',published_at=null from target t where p.id=t.id returning p.id), assets as (update media_assets m set state='rejected',updated_at=now() from public_post_media pm join removed r on r.id=pm.post_id where m.id=pm.media_id returning m.approved_key), case_log as (insert into moderation_cases(target_kind,target_id,source,reason_code,priority,status,outcome,publication_state,assigned_subject,reason,resolved_at) select 'post',r.id,'moderator_removal','moderator_removed','normal','resolved','rejected','removed',${actor.subject},${reason},now() from removed r returning id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,previous_value,new_value) select ${actor.subject},'moderator_removed_published_post','public_post',r.id::text,${randomUUID()},${reason},jsonb_build_object('publicationState','published'),jsonb_build_object('publicationState','removed','caseId',c.id) from removed r join case_log c on true returning id) select r.id,a.approved_key from removed r cross join logged l left join assets a on true`;
    if(!rows.length)return json({error:'Published post not found or already removed.'},404);
    for(const row of rows)if(row.approved_key)await deleteObject(approvedBucket(),row.approved_key).catch(()=>{});
    return json({removed:true,id:postId});
  }
  if (path === '/api/admin/cases' && request.method === 'GET') {
    const restricted = url.searchParams.get('restricted') === 'true';
    if (restricted) await adminSession(request, roleMap.child);
    else await adminSession(request, roleMap.queue);
    const rows = await sql`select c.id, c.case_number, c.target_kind, c.target_id, c.account_id, c.media_id, c.source, c.reason_code, c.priority, c.status, c.outcome, c.publication_state, c.restricted, c.assigned_subject, c.reason, c.version, c.created_at, c.updated_at, case when not c.restricted then left(t.body,4000) else null end content_body, m.content_type media_type, m.byte_size media_bytes, coalesce((select bool_or(coalesce(d.category_scores->'categories'->>'sexual','false')='true' or coalesce(d.category_scores->'categories'->>'sexual/minors','false')='true') from detector_runs d where d.case_id=c.id and d.provider='openai'),false) media_sexual_flag, coalesce((select jsonb_agg(jsonb_build_object('provider',d.provider,'state',d.state,'required',d.required,'summary',d.safe_summary,'resultCode',d.result_code,'completedAt',d.completed_at) order by d.created_at) from detector_runs d where d.case_id=c.id), '[]'::jsonb) detectors from moderation_cases c left join moderation_text_targets t on t.target_kind=c.target_kind and t.target_id=c.target_id left join media_assets m on m.id=c.media_id where c.restricted = ${restricted} and c.status <> 'resolved' order by case c.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, c.created_at asc limit 200`;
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
    let approvedMediaKey=null,approvedPosterKey=null;
    if(action==='approve'){
      const media=await sql`select c.media_id,m.quarantine_key,m.derivative_key,m.poster_key,m.content_type,m.state from moderation_cases c join media_assets m on m.id=c.media_id where c.id=${id} and c.target_kind in ('image','video','upload') limit 1`;
      if(media.length){
        if(input.noNudityConfirmed!==true)return json({error:'Confirm the media review against Rebur’s no-nudity rule before approval.'},400);
        if(media[0].state!=='held')return json({error:'Media must finish private upload processing before approval.'},409);
        if(media[0].content_type.startsWith('image/')){
          const precheck=await sql`select state,result_code,category_scores from detector_runs where case_id=${id} and provider='openai' limit 1`;
          if(precheck[0]?.state==='pending'&&precheck[0]?.result_code==='awaiting_precheck'){
            const imageUrl=await presignPrivateRead(quarantineBucket(),media[0].quarantine_key);
            const moderation=await moderateTextAndImages([{type:'image_url',image_url:{url:imageUrl}}]);
            const state=moderation.flagged?'flagged':'passed';
            const categories=moderation.categories||{};
            await sql`with checked as (update detector_runs set state=${state},model_version=${moderation.model},category_scores=${JSON.stringify({scores:moderation.scores,categories})},result_code=${moderation.flagged?'flagged':'clear'},safe_summary=${moderation.flagged?'OpenAI flagged the manually pre-approved image; held for reviewer assessment':'Image passed OpenAI Moderation after manual pre-approval'},completed_at=now() where case_id=${id} and provider='openai' and state='pending' and result_code='awaiting_precheck' returning case_id), signal as (insert into moderation_cases(target_kind,target_id,account_id,media_id,source,reason_code,priority,status,publication_state,restricted,reason) select 'image',m.id,m.account_id,m.id,'openai_signal','sexual_minors_signal','high','pending','held',true,'OpenAI Moderation returned a child-safety signal after human pre-review; this is a signal, not a finding.' from media_assets m join checked on true where m.id=${media[0].media_id} and ${categories['sexual/minors']===true} on conflict do nothing returning id), metadata as (insert into restricted_case_metadata(case_id,workflow,preservation_state) select id,'provider_signal_assessment','pending' from signal returning case_id), google as (insert into detector_runs(case_id,provider,state,required,result_code,safe_summary) select id,'google_content_safety','pending',true,'approval_pending','Awaiting approved Google integration' from signal returning case_id), signal_openai as (insert into detector_runs(case_id,provider,model_version,state,required,category_scores,result_code,safe_summary,completed_at) select id,'openai',${moderation.model},'flagged',true,${JSON.stringify({scores:moderation.scores,categories})},'sexual_minors_signal','Restricted child-safety review signal; not a finding',now() from signal returning case_id), logged_signal as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,new_value) select ${reviewer.subject},'restricted_openai_signal','moderation_case',s.id::text,${randomUUID()},'Image signal routed to restricted review',true,jsonb_build_object('mediaId',${media[0].media_id}::text,'signal','sexual/minors') from signal s join metadata md on md.case_id=s.id join google g on true join signal_openai so on true returning id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select ${reviewer.subject},${moderation.flagged?'image_openai_flagged_after_preapproval':'image_openai_passed_after_preapproval'},'moderation_case',${id},${randomUUID()},${reason},jsonb_build_object('provider',${moderation.provider}::text,'model',${moderation.model}::text,'flagged',${moderation.flagged}::boolean,'categoryScores',${JSON.stringify({scores:moderation.scores,categories})}::jsonb) from checked returning id) select id from checked join logged on true`;
            if(moderation.flagged)return json({case:{id,status:'pending',publication_state:'held'},message:'OpenAI flagged the image after your pre-review. It remains private and is back in the moderation queue.'},202);
          }
          const decision=await sql`select category_scores from detector_runs where case_id=${id} and provider='openai' limit 1`;const categories=decision[0]?.category_scores?.categories||{};if(categories.sexual===true||categories['sexual/minors']===true){await sql`insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) values (${reviewer.subject},'media_approval_blocked_nudity_policy','moderation_case',${id},${randomUUID()},${reason},jsonb_build_object('policy','no_nudity'))`;return json({error:'This image cannot be approved under Rebur no-nudity policy.'},409);}
        }
        approvedMediaKey=`approved/${media[0].media_id}`;
        const object=await readQuarantinedObject(media[0].derivative_key||media[0].quarantine_key);
        const bytes=await object.Body.transformToByteArray();
        await storeApprovedObject(approvedMediaKey,bytes,media[0].derivative_key?'video/mp4':media[0].content_type,bytes.byteLength);
        if(media[0].content_type.startsWith('video/')&&media[0].poster_key){const poster=await readQuarantinedObject(media[0].poster_key);const posterBytes=await poster.Body.transformToByteArray();approvedPosterKey=`${approvedMediaKey}/poster.jpg`;await storeApprovedObject(approvedPosterKey,posterBytes,'image/jpeg',posterBytes.byteLength);}
      }
    }
    const status = action === 'start' ? 'reviewing' : action === 'escalate' ? 'escalated' : 'resolved';
    const outcome = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : action === 'escalate' ? 'escalated' : null;
    const publication = action === 'approve' ? 'published' : action === 'reject' ? 'removed' : 'held';
    const results = await sql`with prior as materialized (select id,target_kind,target_id,status,outcome,publication_state,restricted,media_id from moderation_cases c where c.id=${id} and c.status <> 'resolved' and (${action} <> 'start' or c.status='pending') and (${action} <> 'approve' or (not exists (select 1 from detector_runs d where d.case_id=c.id and d.required and d.state in ('pending','failed') and d.provider<>'google_content_safety' and not(c.media_id is not null and c.target_kind='video' and d.provider='openai')) and ((c.restricted and exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='google_content_safety' and d.required and d.state in ('passed','flagged')) and (c.target_kind<>'video' or exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='csai_match' and d.required and d.state in ('passed','flagged')))) or (not c.restricted and (c.media_id is not null and exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='upload_processor' and d.required and d.state='passed') and (c.target_kind='video' or exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='openai' and d.required and d.state in ('passed','flagged')) or c.target_kind not in ('image','video','upload'))) or (c.media_id is null and exists(select 1 from detector_runs d where d.case_id=c.id and d.provider='openai' and d.required and d.state in ('passed','flagged'))))))) for update), updated as (update moderation_cases c set status=${status}, outcome=${outcome}, publication_state=${publication}, reason=${reason}, assigned_subject=coalesce(c.assigned_subject,${reviewer.subject}), version=version+1, updated_at=now(), resolved_at=case when ${status}='resolved' then now() else null end from prior p where c.id=p.id returning c.id,c.target_kind,c.target_id,c.status,c.outcome,c.publication_state,c.version,c.restricted,p.media_id,p.status previous_status,p.outcome previous_outcome,p.publication_state previous_publication_state), media_sync as (update media_assets m set state=case when u.outcome='approved' then 'published' else 'rejected' end,approved_key=case when u.outcome='approved' then ${approvedMediaKey} else null end,poster_key=case when u.outcome='approved' then ${approvedPosterKey} else null end,updated_at=now() from updated u where m.id=u.media_id and u.target_kind in ('image','video','upload') and u.outcome in ('approved','rejected') returning m.id), post_publication_sync as (update public_posts p set publication_state='published',published_at=coalesce(p.published_at,now()) from updated u where u.target_kind='post' and u.target_id=p.id and u.outcome='approved' and not exists(select 1 from public_post_media pm join media_assets other on other.id=pm.media_id where pm.post_id=p.id and other.state<>'published') returning p.id), publication_sync as (update public_posts p set publication_state='published',published_at=coalesce(p.published_at,now()) from updated u where u.outcome='approved' and u.media_id is not null and exists(select 1 from public_post_media pm where pm.media_id=u.media_id and pm.post_id=p.id) and not exists(select 1 from public_post_media pm join media_assets other on other.id=pm.media_id where pm.post_id=p.id and pm.media_id<>u.media_id and other.state<>'published') and exists(select 1 from moderation_cases text_case where text_case.target_kind='post' and text_case.target_id=p.id and text_case.status='resolved' and text_case.outcome='approved') returning p.id), rejected_publication as (update public_posts p set publication_state='removed',published_at=null from updated u where p.id=u.target_id and u.target_kind='post' and u.outcome='rejected' returning p.id), reply_publication_sync as (update public_replies r set publication_state=case when u.outcome='approved' then 'published' else 'removed' end,published_at=case when u.outcome='approved' then coalesce(r.published_at,now()) else null end from updated u where r.id=u.target_id and u.target_kind='reply' and u.outcome in ('approved','rejected') returning r.id), google_substitution as (update detector_runs d set required=false,result_code='manual_review_substitution',safe_summary='Human moderator approved this media while the Google integration is pending' from updated u where u.outcome='approved' and u.media_id is not null and d.case_id=u.id and d.provider='google_content_safety' and d.state='pending' returning d.id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,previous_value,new_value,restricted_access) select ${reviewer.subject},${action},'moderation_case',u.id::text,${randomUUID()},${reason},jsonb_build_object('status',u.previous_status,'outcome',u.previous_outcome,'publicationState',u.previous_publication_state),jsonb_build_object('status',u.status,'outcome',u.outcome,'publicationState',u.publication_state,'version',u.version,'manualGoogleSubstitution',u.media_id is not null,'manualNoNudityAttested',u.media_id is not null),u.restricted from updated u returning id) select u.id,u.status,u.outcome,u.publication_state,u.version from updated u join logged l on true`;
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
    const actor=await adminSession(request, roleMap.audit);
    const rows = await sql`select id,actor_subject,event_type,entity_type,entity_id,request_id,reason,previous_value,new_value,restricted_access,created_at from audit_events where restricted_access=false or ${actor.roles.includes('admin')} order by id desc limit 250`;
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
    const rows = await sql`select c.id,c.case_number,c.target_kind,c.target_id,c.status,c.priority,c.reason_code,c.created_at,m.workflow,m.reporting_deadline,case when m.reporting_deadline<now() then 'overdue' when m.reporting_deadline<now()+interval '24 hours' then 'due_soon' when m.reporting_deadline is not null then 'scheduled' else 'unscheduled' end deadline_state,m.preservation_state,m.retention_until,m.external_reference,m.reporting_status,m.reporting_decision_reason,m.reporting_decided_at,m.ncmec_report_id,m.report_submission_method,m.report_submitted_at,m.preservation_reference,m.preservation_verified_at,encode(a.sha256,'hex') source_sha256,a.sha256_verified_at source_sha256_verified_at,a.content_type source_content_type,a.byte_size source_byte_size,a.received_at source_received_at from moderation_cases c left join restricted_case_metadata m on m.case_id=c.id left join media_assets a on a.id=coalesce(c.media_id,case when c.target_kind in ('image','video','upload') then c.target_id::uuid end) where c.restricted=true and c.status <> 'resolved' order by m.reporting_deadline asc nulls last,c.created_at asc limit 100`;
    await sql`insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,new_value) values (${actor.subject},'restricted_queue_access','child_safety_queue','open',${randomUUID()},'Viewed restricted case metadata',true,jsonb_build_object('caseCount',${rows.length},'caseIds',${JSON.stringify(rows.map(row=>row.id))}::jsonb))`;
    return json({ cases: rows });
  }
  if (path === '/api/admin/child-safety/cases' && request.method === 'POST') {
    const actor = await adminSession(request, roleMap.child); const input = await body(request); const reason = requiredText(input.reason, 'Reason', 2000);
    if(input.action==='register'){
      const requestedKind=requiredText(input.targetKind,'Target type',20),targetId=requiredText(input.targetId,'Target ID',50),priority=input.priority||'normal',workflow=requiredText(input.workflow,'Workflow',80),reasonCode=requiredText(input.reasonCode,'Reason code',80),externalReference=typeof input.externalReference==='string'?input.externalReference.trim().slice(0,200):null;
      if(!['post','media','image','video','upload'].includes(requestedKind)||! /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId)||!['low','normal','high','urgent'].includes(priority))return json({error:'Invalid restricted case reference.'},400);
      let targetKind=requestedKind;
      if(requestedKind!=='post'){
        const media=await sql`select content_type from media_assets where id=${targetId} limit 1`;
        if(!media.length)return json({error:'Media upload ID does not match an existing media item.'},404);
        const actualKind=String(media[0].content_type||'').startsWith('video/')?'video':String(media[0].content_type||'').startsWith('image/')?'image':null;
        if(!actualKind)return json({error:'The media item type is not supported for restricted review.'},400);
        if((requestedKind==='image'||requestedKind==='video')&&requestedKind!==actualKind)return json({error:'The selected media type does not match the media item.'},400);
        targetKind=actualKind;
      }
      let deadline=null;if(input.reportingDeadline){deadline=new Date(input.reportingDeadline);if(!Number.isFinite(deadline.getTime()))return json({error:'Reporting deadline must be a valid date.'},400);deadline=deadline.toISOString();}
      const providers=targetKind==='video'?['google_content_safety','csai_match']:['google_content_safety'];
      const rows=await sql`with created as (insert into moderation_cases(target_kind,target_id,source,reason_code,priority,status,publication_state,restricted,assigned_subject,reason) select ${targetKind},${targetId},'restricted_intake',${reasonCode},${priority},'pending','held',true,${actor.subject},${reason} where (${targetKind}='post' and exists(select 1 from public_posts where id=${targetId})) or (${targetKind}<>'post' and exists(select 1 from media_assets where id=${targetId} and case when ${targetKind}='video' then content_type like 'video/%' when ${targetKind}='image' then content_type like 'image/%' else true end)) returning id,case_number,target_kind,target_id,status,priority,reason_code,created_at), metadata as (insert into restricted_case_metadata(case_id,workflow,reporting_deadline,preservation_state,external_reference) select id,${workflow},${deadline},'pending',${externalReference} from created returning case_id,workflow,reporting_deadline,preservation_state,external_reference), google as (insert into detector_runs(case_id,provider,state,required,result_code,safe_summary) select id,'google_content_safety','pending',true,'approval_pending','Awaiting approved Google integration' from created returning case_id), csai as (insert into detector_runs(case_id,provider,state,required,result_code,safe_summary) select id,'csai_match','pending',true,'approval_pending','Awaiting supported CSAI integration' from created where ${targetKind==='video'} returning case_id), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,new_value) select ${actor.subject},'restricted_case_registered','moderation_case',c.id::text,${randomUUID()},${reason},true,jsonb_build_object('targetKind',c.target_kind,'priority',c.priority,'workflow',m.workflow,'deadline',m.reporting_deadline,'providers',${JSON.stringify(providers)}::jsonb) from created c join metadata m on m.case_id=c.id returning id) select c.* from created c join google g on g.case_id=c.id join logged l on true`;
      if(!rows.length)return json({error:'Target ID does not match an existing post or media asset.'},404);
      return json({case:rows[0]},201);
    }
    const caseId = requiredText(input.caseId, 'Case ID', 50); const status = requiredText(input.status, 'Status', 20);
    if (!['reviewing', 'escalated', 'resolved'].includes(status)) return json({ error: 'Invalid restricted case transition.' }, 400);
    if (status === 'resolved') {
      const safety = await sql`select c.id from moderation_cases c where c.id=${caseId} and c.restricted=true and exists(select 1 from restricted_case_metadata m where m.case_id=c.id and m.reporting_status in ('submitted','not_reportable') and m.reporting_decided_by is not null and m.reporting_decided_at is not null and m.preservation_state in ('preserved','not_required') and (m.reporting_status<>'submitted' or (m.ncmec_report_id is not null and m.report_submitted_at is not null and m.retention_until is not null and jsonb_array_length(m.preservation_manifest)>0))) limit 1`;
      if (!safety.length) return json({ error: 'A reviewer reporting decision and the applicable evidence-preservation step must be recorded before resolution.' }, 409);
    }
    const rows = await sql`with prior as materialized (select id,status from moderation_cases where id=${caseId} and restricted=true and status <> 'resolved' for update), changed as (update moderation_cases c set status=${status},reason=${reason},assigned_subject=coalesce(c.assigned_subject,${actor.subject}),updated_at=now(),resolved_at=case when ${status}='resolved' then now() else null end from prior p where c.id=p.id returning c.id,c.status,p.status previous_status), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,previous_value,new_value) select ${actor.subject},'restricted_case_status','moderation_case',c.id::text,${randomUUID()},${reason},true,jsonb_build_object('status',c.previous_status),jsonb_build_object('status',c.status) from changed c returning id) select c.* from changed c join logged l on true`;
    if (!rows.length) return json({ error: 'Restricted case not found or already resolved.' }, 409);
    return json({ case: rows[0] });
  }
  const restrictedMetadata = path.match(/^\/api\/admin\/child-safety\/cases\/([0-9a-f-]+)\/metadata$/i);
  if (restrictedMetadata && request.method === 'POST') {
    const actor = await adminSession(request, roleMap.child); const input = await body(request); const reason = requiredText(input.reason, 'Reason', 2000);
    const action=input.action;
    if(!['assessment_start','report_decision','report_submitted','preservation_verified','preservation_failed','preservation_not_required'].includes(action))return json({error:'Choose a supported reporting or preservation record.'},400);
    const caseId=restrictedMetadata[1];let rows;
    if(action==='assessment_start'){
      rows=await sql`with prior as materialized(select m.case_id,m.reporting_status from restricted_case_metadata m join moderation_cases c on c.id=m.case_id where m.case_id=${caseId} and c.restricted=true and m.reporting_status='needs_assessment' for update of m), changed as(update restricted_case_metadata m set reporting_status='assessing',updated_at=now() from prior p where m.case_id=p.case_id returning m.case_id,m.reporting_status,p.reporting_status previous_status), logged as(insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,previous_value,new_value) select ${actor.subject},'restricted_reporting_assessment_started','restricted_case',c.case_id::text,${randomUUID()},${reason},true,jsonb_build_object('status',c.previous_status),jsonb_build_object('status',c.reporting_status) from changed c returning id) select c.case_id,c.reporting_status from changed c join logged l on true`;
    }else if(action==='report_decision'){
      const reportingStatus=input.reportingStatus;
      if(!['report_required','not_reportable'].includes(reportingStatus))return json({error:'Reporting decision must be report required or not reportable.'},400);
      rows=await sql`with prior as materialized(select m.case_id,m.reporting_status from restricted_case_metadata m join moderation_cases c on c.id=m.case_id where m.case_id=${caseId} and c.restricted=true and m.reporting_status in ('needs_assessment','assessing','report_required','not_reportable') for update of m), changed as(update restricted_case_metadata m set reporting_status=${reportingStatus},reporting_decision_reason=${reason},reporting_decided_by=${actor.subject},reporting_decided_at=now(),updated_at=now() from prior p where m.case_id=p.case_id returning m.case_id,m.reporting_status,p.reporting_status previous_status), logged as(insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,previous_value,new_value) select ${actor.subject},'restricted_reporting_decision','restricted_case',c.case_id::text,${randomUUID()},${reason},true,jsonb_build_object('status',c.previous_status),jsonb_build_object('status',c.reporting_status) from changed c returning id) select c.case_id,c.reporting_status from changed c join logged l on true`;
    }else if(action==='report_submitted'){
      const reportId=requiredText(input.reportId,'NCMEC report reference',120),method=input.method;
      if(!['api','web_form'].includes(method))return json({error:'Choose how the report was submitted.'},400);
      const reportRecord=requiredText(input.reportRecord,'Non-media report details',12000);
      const submittedAt=new Date(input.submittedAt);if(!input.submittedAt||!Number.isFinite(submittedAt.getTime())||submittedAt.getTime()>Date.now()+300000)return json({error:'Enter the actual NCMEC submission completion time.'},400);const submittedAtIso=submittedAt.toISOString();
      rows=await sql`with prior as materialized(select m.case_id,m.reporting_status from restricted_case_metadata m join moderation_cases c on c.id=m.case_id where m.case_id=${caseId} and c.restricted=true and m.reporting_status='report_required' for update of m), changed as(update restricted_case_metadata m set reporting_status='submitted',ncmec_report_id=${reportId},report_submission_method=${method},report_submitted_at=${submittedAtIso},report_submission_record=${reportRecord},retention_until=${submittedAtIso}::timestamptz+interval '1 year',preservation_state=case when m.preservation_state='not_required' then 'pending' else m.preservation_state end,updated_at=now() from prior p where m.case_id=p.case_id returning m.case_id,m.reporting_status,m.ncmec_report_id,m.report_submission_method,m.report_submitted_at,m.retention_until,m.preservation_state,p.reporting_status previous_status), logged as(insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,previous_value,new_value) select ${actor.subject},'ncmec_report_submission_recorded','restricted_case',c.case_id::text,${randomUUID()},${reason},true,jsonb_build_object('reportingStatus',c.previous_status),jsonb_build_object('reportingStatus',c.reporting_status,'reportReference',c.ncmec_report_id,'method',c.report_submission_method,'submittedAt',c.report_submitted_at,'preserveThrough',c.retention_until,'preservationState',c.preservation_state) from changed c returning id) select c.* from changed c join logged l on true`;
    }else{
      const state=action==='preservation_verified'?'preserved':action==='preservation_failed'?'failed':'not_required';const manifest=action==='preservation_verified'?await preserveRestrictedMedia(sql,caseId):[];const reference=manifest.length?`${restrictedEvidenceBucket()}:cases/${caseId}`:null;
      rows=await sql`with prior as materialized(select m.case_id,m.preservation_state,m.reporting_status from restricted_case_metadata m join moderation_cases c on c.id=m.case_id where m.case_id=${caseId} and c.restricted=true and (m.reporting_status='submitted' or ${state}='failed' or (m.reporting_status='not_reportable' and ${state}='not_required')) for update of m), changed as(update restricted_case_metadata m set preservation_state=${state},preservation_reference=coalesce(${reference},m.preservation_reference),preservation_manifest=case when ${state}='preserved' then ${JSON.stringify(manifest)}::jsonb else m.preservation_manifest end,preservation_verified_at=case when ${state}='preserved' then now() else null end,report_submission_record=case when ${state}='preserved' then null else m.report_submission_record end,updated_at=now() from prior p where m.case_id=p.case_id returning m.case_id,m.preservation_state,m.preservation_reference,m.preservation_manifest,m.preservation_verified_at,p.preservation_state previous_state,p.reporting_status), logged as(insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,restricted_access,previous_value,new_value) select ${actor.subject},'evidence_preservation_status','restricted_case',c.case_id::text,${randomUUID()},${reason},true,jsonb_build_object('preservationState',c.previous_state),jsonb_build_object('preservationState',c.preservation_state,'reference',c.preservation_reference,'manifest',c.preservation_manifest,'verifiedAt',c.preservation_verified_at,'reportingStatus',c.reporting_status) from changed c returning id) select c.* from changed c join logged l on true`;
    }
    if (!rows.length) return json({ error:'Restricted case metadata was not found' },404);
    return json({ metadata:rows[0] });
  }
  return json({ error: 'Not found' }, 404);
}
