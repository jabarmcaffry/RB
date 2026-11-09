import { database } from './db.mjs';
import { publicSession, rateLimit } from './public-auth.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const bad=(message,status=400)=>Object.assign(new Error(message),{status,code:'invalid_input'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const settingsKeys=new Set(['theme','readingSize','reducedMotion','personalizeInterests','followingFeed','notifyReplies','notifyFollowedPosts','notifyLikes','notifyMentions','notifyReposts','notifyFollows','notifyEmail','notifyPush','loginAlerts','dataSaver','autoplayVideos','mutedWords']);
const settingsValid=(value)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([key,item])=>settingsKeys.has(key)&&(
  key==='theme'?['system','light','dark'].includes(item):key==='readingSize'?['normal','large'].includes(item):key==='mutedWords'?typeof item==='string'&&item.length<=4000:typeof item==='boolean'));
function normalize(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['settings','homepage','saves','dislikes','engagement','notices','reposts'].includes(key)))throw bad('Invalid account state.');
  const ids=(field,max)=>{const list=value[field]??[];if(!Array.isArray(list)||list.length>max||!list.every(item=>typeof item==='string'&&uuid.test(item)))throw bad(`Invalid ${field}.`);return [...new Set(list)];};
  if(!settingsValid(value.settings||{}))throw bad('Invalid settings.');
  if(value.homepage!==undefined&&!['home','for-you'].includes(value.homepage))throw bad('Invalid homepage.');
  const engagement=value.engagement??[];
  if(!Array.isArray(engagement)||engagement.length>5000||!engagement.every(item=>item&&uuid.test(item.post)&&typeof item.viewer==='string'&&item.viewer.length<=80&&typeof item.context==='string'&&item.context.length<=500&&['impression','click','read','share','dwell'].includes(item.kind)&&Number.isFinite(item.at)&&item.at>0&&(item.position===undefined||(Number.isSafeInteger(item.position)&&item.position>=0))&&(item.kind==='dwell'?Number.isSafeInteger(item.durationMs)&&item.durationMs>=1000:item.durationMs===undefined)))throw bad('Invalid feed activity.');
  const notices=value.notices??[];
  if(!Array.isArray(notices)||notices.length>1000||!notices.every(item=>item&&uuid.test(item.id)&&uuid.test(item.actor)&&uuid.test(item.post)&&typeof item.text==='string'&&item.text.length<=500&&typeof item.read==='boolean'&&Number.isFinite(item.created)&&['reply','post','like','mention','repost','follow','followRequest'].includes(item.kind)))throw bad('Invalid notifications.');
  const reposts=value.reposts??[];
  if(!Array.isArray(reposts)||reposts.length>5000||!reposts.every(item=>item&&uuid.test(item.post)&&uuid.test(item.id)&&Number.isFinite(item.created)&&(item.comment===undefined||typeof item.comment==='string'&&item.comment.length<=500)))throw bad('Invalid reposts.');
  return {settings:value.settings||{},homepage:value.homepage||'for-you',saves:ids('saves',10000),dislikes:ids('dislikes',10000),engagement,notices,reposts};
}
export async function handlePublicState(request){
  const viewer=await publicSession(request);await rateLimit(request,viewer.id,120,{windowSeconds:60});
  if(request.method==='GET'){
    const rows=await database()`select state from public_account_state where account_id=${viewer.id}`;
    const state=rows[0]?.state||{};
    if(viewer.activity_restricted){
      state.engagement=[];
      state.settings={...state.settings,personalizeInterests:false};
    }
    return json({state,activityRestricted:viewer.activity_restricted,autoplayRestricted:viewer.autoplay_restricted});
  }
  if(request.method!=='PUT')return json({error:'Not found'},404);
  let input;try{input=await request.json();}catch{throw bad('Expected a JSON object.');}
  const state=normalize(input);
  state.engagement=state.engagement.map(event=>({...event,viewer:`person:${viewer.id}`}));
  state.reposts=state.reposts.filter(repost=>repost.user===viewer.id).map(repost=>({...repost,user:viewer.id}));
  const sql=database();
  const payload=JSON.stringify(state);
  // Lock the account while writing so a concurrent birthday correction cannot
  // be followed by a stale write that restores behavioral history.
  const [saved]=await sql`with account as materialized (
      select id,coalesce(birth_date>(current_date-interval '18 years')::date,false) restricted
      from user_accounts where id=${viewer.id} and status in ('active','warned') and beta_access='approved' for update
    ), state as (
      insert into public_account_state(account_id,state,updated_at)
      select id,case when restricted then
        jsonb_set(jsonb_set(${payload}::jsonb,'{engagement}','[]'::jsonb),'{settings,personalizeInterests}','false'::jsonb)
        else ${payload}::jsonb end,now() from account
      on conflict(account_id) do update set state=excluded.state,updated_at=now() returning updated_at
    ) select state.updated_at,account.restricted from state cross join account`;
  if(!saved)return json({error:'Sign in required.'},401);
  if(!saved.restricted&&state.engagement.length)await sql`with allowed as materialized (select id from user_accounts where id=${viewer.id} and status in ('active','warned') and beta_access='approved' and (birth_date is null or birth_date<=(current_date-interval '18 years')::date) for update),events as (select (event->>'post')::uuid post_id,event->>'kind' kind,event->>'context' context,nullif(event->>'position','')::integer position,coalesce(nullif(event->>'durationMs','')::bigint,0) duration_ms,to_timestamp((event->>'at')::double precision/1000)::date event_day from jsonb_array_elements(${JSON.stringify(state.engagement)}::jsonb) event),visible as (select e.* from events e join public_posts p on p.id=e.post_id join user_accounts author on author.id=p.account_id join public_profiles profile on profile.account_id=author.id where p.publication_state='published' and author.status in ('active','warned') and author.beta_access='approved' and (p.account_id=${viewer.id} or (not profile.private_account and p.audience='everyone') or (p.audience<>'private' and exists(select 1 from public_follows f where f.requester_id=${viewer.id} and f.recipient_id=p.account_id and (p.audience<>'followers' or exists(select 1 from public_follows mutual where mutual.requester_id=p.account_id and mutual.recipient_id=${viewer.id}))))) and not exists(select 1 from public_blocks b where (b.blocker_id=${viewer.id} and b.blocked_id=p.account_id) or (b.blocker_id=p.account_id and b.blocked_id=${viewer.id})) and e.event_day<=current_date and e.event_day>=current_date-interval '180 days') insert into public_post_engagement(post_id,account_id,kind,context,position,event_day,duration_ms) select post_id,${viewer.id},kind,context,position,event_day,duration_ms from visible cross join allowed where true on conflict(post_id,account_id,kind,context,event_day) do update set duration_ms=greatest(public_post_engagement.duration_ms,excluded.duration_ms) where excluded.kind='dwell' and excluded.duration_ms>public_post_engagement.duration_ms`;
  return json({saved:true,updatedAt:saved.updated_at});
}
