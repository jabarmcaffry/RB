import { database } from './db.mjs';
import { publicSession, publicSessionHash, rateLimit } from './public-auth.mjs';
import { publicVapidKey } from './notification-delivery.mjs';
import {accountSupportExport} from './support.mjs';
import {clearAccountActivity} from './account-activity.mjs';
import {privacyState,privacyConsentVersion} from './privacy-policy.mjs';

const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
const bad=(message,status=400)=>Object.assign(new Error(message),{status,code:'invalid_input'});

export async function handlePublicAccount(request,url){
  const path=url.pathname;
  const dataRequest=path==='/api/account/export'&&request.method==='GET';
  const user=await publicSession(request,{allowRestrictedRegion:dataRequest,allowUnacceptedTerms:dataRequest}),sql=database();
  if(path==='/api/account/privacy'&&request.method==='GET')return json(user.privacy);
  if(path==='/api/account/privacy'&&request.method==='PATCH'){
    await rateLimit(request,`${user.id}:privacy`,30,{windowSeconds:60});
    let data;try{data=await request.json();}catch{throw bad('Expected a JSON object.');}
    const {purpose,enabled,noticeVersion,confirmed}=data||{};
    if(!['personalization','analytics'].includes(purpose)||typeof enabled!=='boolean')throw bad('Choose a valid privacy setting.');
    if(enabled&&user.privacy.requiresConsent&&(noticeVersion!==privacyConsentVersion||confirmed!==true))throw bad('Review this activity choice before enabling it.',409);
    if(enabled&&purpose==='personalization'&&['parent_required','location_unknown'].includes(user.privacy.personalizationReason)){
      return json({error:user.privacy.locationKnown?'Personalized recommendations need verified parental permission for this account.':'We need to confirm your region before enabling personalized recommendations.',code:user.privacy.personalizationReason},409);
    }
    const choice=JSON.stringify({granted:enabled,noticeVersion:privacyConsentVersion,updatedAt:new Date().toISOString()});
    const [account]=await sql`with changed as (
      update user_accounts set privacy_choices=jsonb_set(privacy_choices,array[${purpose}]::text[],${choice}::jsonb,true),updated_at=now()
      where id=${user.id} and status in ('active','warned') and beta_access='approved'
        and birth_date is not distinct from ${user.birth_date}::date
      returning id,birth_date::text birth_date,privacy_choices::text privacy_choices
    ), cleared_events as (
      delete from public_post_engagement e using changed a where e.account_id=a.id and ${purpose==='analytics'&&!enabled}
    ), settings as (
      update public_account_state s set state=case when ${purpose==='personalization'}
        then jsonb_set(jsonb_set(s.state,'{engagement}','[]'::jsonb,true),'{settings}',coalesce(s.state->'settings','{}'::jsonb)||jsonb_build_object('personalizeInterests',${enabled}::boolean),true)
        else s.state end,updated_at=now() from changed a where s.account_id=a.id
    ), logged as (
      insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value)
      select id::text,'privacy_choice_changed','user_account',id::text,gen_random_uuid()::text,'User-selected activity choice',jsonb_build_object('purpose',${purpose}::text,'enabled',${enabled}::boolean,'noticeVersion',${privacyConsentVersion}::text) from changed
    ) select * from changed`;
    if(!account)return json({error:'Your account changed. Reopen privacy settings and try again.'},409);
    return json(privacyState(account));
  }
  if(path==='/api/account/sessions'&&request.method==='GET'){
    const current=publicSessionHash(request);
    const rows=await sql`select encode(token_hash,'hex') id,user_agent,created_at,expires_at,last_seen_at,token_hash=${current} current from public_sessions where account_id=${user.id} and revoked_at is null and expires_at>now() order by last_seen_at desc nulls last`;
    return json({sessions:rows.map(row=>({id:row.id,userAgent:row.user_agent||'',createdAt:row.created_at,lastSeenAt:row.last_seen_at,expiresAt:row.expires_at,current:row.current}))});
  }
  if(path==='/api/account/sessions'&&request.method==='DELETE'){
    const current=publicSessionHash(request);const rows=await sql`update public_sessions set revoked_at=now() where account_id=${user.id} and revoked_at is null and token_hash<>${current} returning token_hash`;
    return json({revoked:rows.length});
  }
  const sessionMatch=path.match(/^\/api\/account\/sessions\/([0-9a-f]{64})$/i);
  if(sessionMatch&&request.method==='DELETE'){
    const target=Buffer.from(sessionMatch[1],'hex'),current=publicSessionHash(request);
    if(target.equals(current))throw bad('Use Log out to end the current session.');
    const rows=await sql`update public_sessions set revoked_at=now() where account_id=${user.id} and token_hash=${target} and revoked_at is null returning token_hash`;
    if(!rows.length)return json({error:'Session not found.'},404);
    return json({revoked:true});
  }
  if(path==='/api/account/export'&&request.method==='GET'){
    await rateLimit(request,`${user.id}:export`,4);
    const [account,profile,posts,replies,follows,blocks,postLikes,replyLikes,notifications,reports,state,media,supportRequests]=await Promise.all([
      sql`select id,username,display_name,email,email_verified_at,created_at,terms_accepted_at,terms_version,two_step_enabled,status,birth_date::text birth_date,birth_date_corrected_at,username_changed_at,privacy_choices::text privacy_choices from user_accounts where id=${user.id}`,
      sql`select bio,private_account,allow_crawling,allow_replies,allow_mentions,post_audience,allow_messages,show_activity_status,show_profile_in_recommendations,avatar_media_id,updated_at from public_profiles where account_id=${user.id}`,
      sql`select id,body,audience,publication_state,created_at,published_at,quoted_post_id from public_posts where account_id=${user.id} order by created_at`,
      sql`select r.id,r.post_id,r.parent_id,r.body,r.publication_state,r.created_at,r.published_at from public_replies r where r.account_id=${user.id} order by r.created_at`,
      sql`select a.username,f.created_at,'following'::text direction from public_follows f join user_accounts a on a.id=f.recipient_id where f.requester_id=${user.id} union all select a.username,f.created_at,'follower'::text direction from public_follows f join user_accounts a on a.id=f.requester_id where f.recipient_id=${user.id}`,
      sql`select a.username,b.created_at from public_blocks b join user_accounts a on a.id=b.blocked_id where b.blocker_id=${user.id}`,
      sql`select l.post_id,l.created_at from public_post_likes l where l.account_id=${user.id}`,
      sql`select l.reply_id,l.created_at from public_reply_likes l where l.account_id=${user.id}`,
      sql`select id,actor_id,target_kind,target_id,kind,body,read_at,created_at from public_notifications where recipient_id=${user.id} order by created_at`,
      sql`select r.id,r.group_id,r.description,r.created_at,g.target_kind,g.target_id,g.category,g.status from user_reports r join grouped_reports g on g.id=r.group_id where r.reporter_account_id=${user.id} order by r.created_at`,
      sql`select state,updated_at from public_account_state where account_id=${user.id}`,
      sql`select id,content_type,byte_size,state,purpose,created_at,updated_at,fast_start_verified_at,processing_version from media_assets where account_id=${user.id} order by created_at`,
      accountSupportExport(sql,user.id)
    ]);
    const payload={format:'rebur-account-export-v1',exportedAt:new Date().toISOString(),account:account[0]||null,profile:profile[0]||null,posts,replies,follows,blocks,postLikes,replyLikes,notifications,reports,preferences:state[0]?.state||{},preferencesUpdatedAt:state[0]?.updated_at||null,media,supportRequests};
    return json(payload,200,{'content-disposition':`attachment; filename="rebur-account-export-${new Date().toISOString().slice(0,10)}.json"`});
  }
  if(path==='/api/account/activity'&&request.method==='DELETE'){
    await rateLimit(request,`${user.id}:activity-reset`,10);
    return json({cleared:true,eventsRemoved:await clearAccountActivity(sql,user.id)});
  }
  if(path==='/api/account/push-subscriptions'&&request.method==='POST'){
    let value;try{value=await request.json();}catch{throw bad('Expected a JSON object.');}
    const endpoint=String(value.endpoint||''),p256dh=String(value.keys?.p256dh||''),auth=String(value.keys?.auth||'');
    let endpointHost='',secureEndpoint=false;try{const parsed=new URL(endpoint);endpointHost=parsed.hostname.toLowerCase();secureEndpoint=parsed.protocol==='https:';}catch{}
    const trustedPushHost=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].some(host=>endpointHost===host||endpointHost.endsWith(`.${host}`));
    if(endpoint.length>2048||!secureEndpoint||!trustedPushHost||p256dh.length<20||p256dh.length>256||auth.length<10||auth.length>128)throw bad('Invalid push subscription.');
    await sql`insert into public_push_subscriptions(account_id,endpoint,p256dh,auth_secret) values (${user.id},${endpoint},${p256dh},${auth}) on conflict(account_id,endpoint) do update set p256dh=excluded.p256dh,auth_secret=excluded.auth_secret,last_used_at=now()`;
    return json({saved:true},201);
  }
  if(path==='/api/account/push-key'&&request.method==='GET')return json({publicKey:await publicVapidKey()});
  if(path==='/api/account/push-subscriptions'&&request.method==='DELETE'){
    let value;try{value=await request.json();}catch{throw bad('Expected a JSON object.');}
    const endpoint=String(value.endpoint||'');if(endpoint.length>2048)throw bad('Invalid endpoint.');
    await sql`delete from public_push_subscriptions where account_id=${user.id} and endpoint=${endpoint}`;return json({removed:true});
  }
  return json({error:'Not found'},404);
}
