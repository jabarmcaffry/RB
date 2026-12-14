import { randomUUID } from 'node:crypto';
import { database } from '../../infrastructure/database.mjs';
import {publicSession} from './auth.mjs';
import {rateLimit} from '../../features/auth/rate-limit.mjs';
import { deliverActivityNotification as deliverNotification } from '../../features/notifications/delivery.mjs';
import { profileNameParts } from '../../features/profile/names.mjs';
import limits from '../../../src/shared/runtime/content-limits.json' with {type:'json'};

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bad=(message,status=400)=>Object.assign(new Error(message),{status,code:'invalid_input'});
async function body(request){try{const value=await request.json();if(!value||typeof value!=='object'||Array.isArray(value))throw 0;return value;}catch{throw bad('Expected a JSON object');}}
function publicProfile(row){return {id:row.id,username:row.username,name:row.display_name,bio:row.bio||'',avatarId:row.avatar_id??null,verified:!!row.profile_verified_at,privateAccount:!!row.private_account,allowCrawling:!!row.allow_crawling,allowReplies:row.allow_replies||'everyone',allowMentions:row.allow_mentions||'everyone',postAudience:row.post_audience||'everyone',followers:Number(row.followers||0),following:Number(row.following||0),posts:Number(row.posts||0)};}
async function notify(sql,recipient,actor,targetKind,targetId,kind,text,setting){
  await deliverNotification(recipient,actor,targetKind,targetId,kind,text,setting);
}

export async function handlePublicSocial(request,url,dependencies={}){
  const path=url.pathname,sql=dependencies.sql||database();
  const session=dependencies.session||publicSession,limitRate=dependencies.rateLimit||rateLimit;
  const connections=path.match(/^\/api\/profiles\/([a-zA-Z0-9_.-]{1,50})\/(followers|following)$/);
  if(connections&&request.method==='GET'){
    let viewer=null;
    try{viewer=await session(request);}catch{}
    const viewerId=viewer?.id??null,followers=connections[2]==='followers';
    const offset=Number(url.searchParams.get('offset')||0);
    if(!Number.isSafeInteger(offset)||offset<0||offset>100000)throw bad('Invalid page.');
    const rows=await sql`
      with visible_profile as (
      select a.id from user_accounts a join public_profiles p on p.account_id=a.id
      where lower(a.username)=lower(${connections[1]}) and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null
        and (not p.private_account or a.id=${viewerId}::uuid or exists(
          select 1 from public_follows f where f.requester_id=${viewerId}::uuid and f.recipient_id=a.id
        ))
        and not exists(select 1 from public_blocks b where
          (b.blocker_id=${viewerId}::uuid and b.blocked_id=a.id) or (b.blocker_id=a.id and b.blocked_id=${viewerId}::uuid)
        )
      )
      select connection.* from visible_profile p left join lateral (
        select a.id,a.username,a.display_name,a.profile_verified_at,photo.avatar_id
        from public_follows f
        join user_accounts a on a.id=case when ${followers}::boolean then f.requester_id else f.recipient_id end
        join public_profile_photos photo on photo.account_id=a.id
        where (case when ${followers}::boolean then f.recipient_id else f.requester_id end)=p.id
          and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null
          and not exists(select 1 from public_blocks b where
            (b.blocker_id=${viewerId}::uuid and b.blocked_id=a.id) or (b.blocker_id=a.id and b.blocked_id=${viewerId}::uuid)
          )
        order by a.username,a.id limit 31 offset ${offset}
      ) connection on true order by connection.username,connection.id
    `;
    if(!rows.length)return json({error:'This list is unavailable.'},404);
    const people=rows.filter(row=>row.id).slice(0,30).map(row=>({id:row.id,username:row.username,name:row.display_name,avatarId:row.avatar_id,verified:!!row.profile_verified_at}));
    return json({people,nextOffset:rows.length>30?offset+30:null});
  }
  if(path==='/api/profiles'&&request.method==='GET'){
    const query=(url.searchParams.get('q')||'').trim().replace(/^@/,'').slice(0,50);if(query.length<2)return json({profiles:[]});
    const rows=await sql`select a.id,a.username,a.display_name,a.profile_verified_at,p.bio,p.private_account,p.allow_crawling,p.allow_replies,p.allow_mentions,p.post_audience,(select avatar_id from public_profile_photos where account_id=a.id) avatar_id,(select count(*) from public_follows f where f.recipient_id=a.id) followers,(select count(*) from public_follows f where f.requester_id=a.id) following,(select count(*) from public_posts x where x.account_id=a.id and x.publication_state='published' and x.audience<>'private' and x.quoted_post_id is null) posts from user_accounts a join public_profiles p on p.account_id=a.id where a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null and lower(a.username) like ${query.toLowerCase()+'%'} order by a.username limit 20`;
    return json({profiles:rows.map(publicProfile)});
  }
  const match=path.match(/^\/api\/profiles\/([a-zA-Z0-9_.-]{1,50})$/);
  if(match&&request.method==='GET'){
    const rows=await sql`select a.id,a.username,a.display_name,a.profile_verified_at,p.bio,p.private_account,p.allow_crawling,p.allow_replies,p.allow_mentions,p.post_audience,(select avatar_id from public_profile_photos where account_id=a.id) avatar_id,(select count(*) from public_follows f where f.recipient_id=a.id) followers,(select count(*) from public_follows f where f.requester_id=a.id) following,(select count(*) from public_posts x where x.account_id=a.id and x.publication_state='published' and x.audience<>'private' and x.quoted_post_id is null) posts from user_accounts a join public_profiles p on p.account_id=a.id where lower(a.username)=lower(${match[1]}) and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null limit 1`;
    if(!rows.length)return json({error:'Profile not found'},404);
    let viewer=null;try{viewer=await session(request);}catch{}
    const profile=rows[0];let relation={following:false,requested:false,blocked:false};
    if(viewer){const rel=await sql`select exists(select 1 from public_follows where requester_id=${viewer.id} and recipient_id=${profile.id}) following,exists(select 1 from public_follow_requests where requester_id=${viewer.id} and recipient_id=${profile.id}) requested,exists(select 1 from public_blocks where blocker_id=${viewer.id} and blocked_id=${profile.id}) blocked`;relation=rel[0];}
    const [owner]=viewer?.id===profile.id?await sql`select a.first_name,a.last_name,photo.avatar_review
      from user_accounts a left join public_profile_photos photo on photo.account_id=a.id where a.id=${profile.id}`:[];
    return json({profile:{...publicProfile(profile),...(owner?{firstName:owner.first_name,lastName:owner.last_name,avatarReview:owner.avatar_review}:{})},relation,canViewPosts:!profile.private_account||!!relation.following||viewer?.id===profile.id});
  }
  if(path==='/api/profile'&&request.method==='PATCH'){
    const viewer=await session(request);await limitRate(request,viewer.id,30);const data=await body(request);
    const parts=profileNameParts(data);
    const name=parts?.name??(typeof data.name==='string'?data.name.trim():null),bio=typeof data.bio==='string'?data.bio.trim():null;
    if(name!==null&&(!name||name.length>50))throw bad('Enter a display name up to 50 characters.');
    if(bio!==null&&bio.length>limits.profileBioCharacters)throw bad(`Your bio can be up to ${limits.profileBioCharacters} characters.`);
    const username=typeof data.username==='string'?data.username.trim().toLowerCase():null;
    if(data.username!==undefined&&(!username||!/^[a-z0-9_]{3,20}$/.test(username)))throw bad('Use 3–20 letters, numbers, or underscores for your username.');
    const privateAccount=typeof data.privateAccount==='boolean'?data.privateAccount:null,allowCrawling=typeof data.allowCrawling==='boolean'?data.allowCrawling:null,allowReplies=data.allowReplies===undefined?null:['everyone','following','mentioned'].includes(data.allowReplies)?data.allowReplies:null,allowMentions=data.allowMentions===undefined?null:['everyone','following','none'].includes(data.allowMentions)?data.allowMentions:null,postAudience=['everyone','followers','private'].includes(data.postAudience)?data.postAudience:null;
    if(data.privateAccount!==undefined&&privateAccount===null||data.allowCrawling!==undefined&&allowCrawling===null||data.allowReplies!==undefined&&allowReplies===null||data.allowMentions!==undefined&&allowMentions===null||data.postAudience!==undefined&&postAudience===null)throw bad('Account settings are invalid.');
    const changePhoto=Object.hasOwn(data,'avatarId');
    const avatarId=changePhoto?data.avatarId:null;
    if(avatarId!==null&&(typeof avatarId!=='string'||!idPattern.test(avatarId)))throw bad('Invalid profile photo.');
    const rows=await sql`with eligible_photo as materialized (
      select id from media_assets
      where id=${avatarId}::uuid and account_id=${viewer.id} and purpose='profile_photo'
        and state in ('uploaded','processing','processed','held','published')
      for update
    ), account as (
      update user_accounts set
        username=coalesce(${username}::text,username),username_changed_at=case when ${username}::text is not null and ${username}::text<>lower(username) then now() else username_changed_at end,display_name=coalesce(${name}::text,display_name),
        first_name=case when ${!!parts}::boolean then ${parts?.firstName??null}::text when ${name}::text<>display_name then null else first_name end,
        last_name=case when ${!!parts}::boolean then ${parts?.lastName??null}::text when ${name}::text<>display_name then null else last_name end,
        updated_at=now()
      where id=${viewer.id} and (not ${changePhoto}::boolean or ${avatarId}::uuid is null or exists(select 1 from eligible_photo))
        and (${username}::text is null or ${username}::text=lower(username) or username_changed_at is null or username_changed_at<=now()-interval '14 days')
      returning id,username,display_name,first_name,last_name,profile_verified_at
    ), profile as (insert into public_profiles(account_id,bio,private_account,allow_crawling,allow_replies,allow_mentions,post_audience,avatar_media_id) select id,coalesce(${bio}::text,''),coalesce(${privateAccount},false),coalesce(${allowCrawling},true),coalesce(${allowReplies},'everyone'),coalesce(${allowMentions},'everyone'),coalesce(${postAudience},'everyone'),${avatarId}::uuid from account where true on conflict(account_id) do update set bio=coalesce(${bio}::text,public_profiles.bio),private_account=coalesce(${privateAccount},public_profiles.private_account),allow_crawling=coalesce(${allowCrawling},public_profiles.allow_crawling),allow_replies=coalesce(${allowReplies},public_profiles.allow_replies),allow_mentions=coalesce(${allowMentions},public_profiles.allow_mentions),post_audience=coalesce(${postAudience},public_profiles.post_audience),
      avatar_media_id=case when ${changePhoto}::boolean then excluded.avatar_media_id else public_profiles.avatar_media_id end,
      avatar_previous_id=case
        when not ${changePhoto}::boolean or excluded.avatar_media_id=public_profiles.avatar_media_id then public_profiles.avatar_previous_id
        when excluded.avatar_media_id is null then null
        else (select avatar_id from public_profile_photos where account_id=public_profiles.account_id)
      end,updated_at=now() returning *) select a.*,p.bio,p.private_account,p.allow_crawling,p.allow_replies,p.allow_mentions,p.post_audience from account a join profile p on p.account_id=a.id`
      .catch(error=>{
        if(error.code==='23505'&&['user_accounts_username_key','user_accounts_username_lower_idx'].includes(error.constraint))
          throw Object.assign(new Error('That username is already in use.'),{status:409,code:'username_unavailable'});
        throw error;
      });
    if(!rows.length){
      if(username!==null){
        const [account]=await sql`select username,username_changed_at,username_changed_at+interval '14 days' available_at
          from user_accounts where id=${viewer.id} and lower(username)<>${username} and username_changed_at>now()-interval '14 days'`;
        if(account){
          const availableAt=new Date(account.available_at).toISOString();
          return json({error:`You can change your username again on ${new Date(availableAt).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'})} UTC.`,code:'username_cooldown',availableAt},409);
        }
      }
      throw bad('This photo is unavailable. Choose another photo.',409);
    }
    const [photo]=await sql`select avatar_id,avatar_review from public_profile_photos where account_id=${viewer.id}`;
    return json({profile:{...publicProfile({...rows[0],...photo}),firstName:rows[0].first_name,lastName:rows[0].last_name,avatarReview:photo?.avatar_review??null}});
  }
  if(path==='/api/social'&&request.method==='GET'){
    const viewer=await session(request);const [follows,requests,blocked]=await Promise.all([
      sql`select f.requester_id,f.recipient_id from public_follows f where f.requester_id=${viewer.id} or f.recipient_id=${viewer.id}`,
      sql`select r.requester_id,r.recipient_id,r.created_at,a.username,a.display_name,a.profile_verified_at,p.bio,(select avatar_id from public_profile_photos where account_id=a.id) avatar_id from public_follow_requests r join user_accounts a on a.id=r.requester_id join public_profiles p on p.account_id=a.id where r.recipient_id=${viewer.id} or r.requester_id=${viewer.id} order by r.created_at`,
      sql`select blocker_id,blocked_id from public_blocks where blocker_id=${viewer.id} or blocked_id=${viewer.id}`
    ]);
    return json({follows:follows.map(row=>({requester:row.requester_id,recipient:row.recipient_id})),requests:requests.map(row=>({requester:row.requester_id,recipient:row.recipient_id,created:Date.parse(row.created_at),person:{id:row.requester_id,username:row.username,name:row.display_name,bio:row.bio||'',avatarId:row.avatar_id,verified:!!row.profile_verified_at}})),blocks:blocked.map(row=>({blocker:row.blocker_id,blocked:row.blocked_id}))});
  }
  const follow=path.match(/^\/api\/follows\/([0-9a-f-]+)$/i);
  if(follow&&['POST','DELETE'].includes(request.method)){
    const viewer=await session(request),recipient=follow[1];if(!idPattern.test(recipient)||recipient===viewer.id)throw bad('Invalid account.');await limitRate(request,viewer.id,60);
    if(request.method==='DELETE'){await sql`delete from public_follows where requester_id=${viewer.id} and recipient_id=${recipient}`;await sql`delete from public_follow_requests where requester_id=${viewer.id} and recipient_id=${recipient}`;return json({following:false,requested:false});}
    const rows=await sql`select a.id,p.private_account,exists(select 1 from public_follows f where f.requester_id=${viewer.id} and f.recipient_id=a.id) following,exists(select 1 from public_blocks b where (b.blocker_id=a.id and b.blocked_id=${viewer.id}) or (b.blocker_id=${viewer.id} and b.blocked_id=a.id)) blocked from user_accounts a join public_profiles p on p.account_id=a.id where a.id=${recipient} and a.email_verified_at is not null and a.status in ('active','warned') and a.beta_access='approved'`;
    if(!rows.length||rows[0].blocked)return json({error:'Account is unavailable.'},404);
    if(rows[0].following)return json({following:true,requested:false});
    if(rows[0].private_account){const inserted=await sql`insert into public_follow_requests(requester_id,recipient_id) values (${viewer.id},${recipient}) on conflict do nothing returning requester_id`;if(inserted.length)await notify(sql,recipient,viewer.id,'profile',viewer.id,'followRequest',`${viewer.display_name} requested to follow you.`,'notifyFollows');return json({following:false,requested:true},202);}
    const inserted=await sql`insert into public_follows(requester_id,recipient_id) values (${viewer.id},${recipient}) on conflict do nothing returning requester_id`;if(inserted.length)await notify(sql,recipient,viewer.id,'profile',viewer.id,'follow',`${viewer.display_name} followed you.`,'notifyFollows');
    return json({following:true,requested:false});
  }
  const decision=path.match(/^\/api\/follow-requests\/([0-9a-f-]+)$/i);
  if(decision&&request.method==='POST'){
    const viewer=await session(request),data=await body(request),requester=decision[1];if(!idPattern.test(requester)||!['approve','decline'].includes(data.action))throw bad('Invalid follow request decision.');await limitRate(request,viewer.id,60);
    if(data.action==='approve'){
      const rows=await sql`with accepted as (delete from public_follow_requests where requester_id=${requester} and recipient_id=${viewer.id} returning requester_id,recipient_id), followed as (insert into public_follows(requester_id,recipient_id) select requester_id,recipient_id from accepted where not exists(select 1 from public_blocks b where (b.blocker_id=accepted.requester_id and b.blocked_id=accepted.recipient_id) or (b.blocker_id=accepted.recipient_id and b.blocked_id=accepted.requester_id)) on conflict do nothing returning requester_id) select requester_id from followed`;
      if(!rows.length)return json({error:'Follow request not found or blocked.'},404);await notify(sql,requester,viewer.id,'profile',viewer.id,'follow',`${viewer.display_name} approved your follow request.`,'notifyFollows');
    }else{const rows=await sql`delete from public_follow_requests where requester_id=${requester} and recipient_id=${viewer.id} returning requester_id`;if(!rows.length)return json({error:'Follow request not found.'},404);}
    return json({accepted:data.action==='approve'});
  }
  const block=path.match(/^\/api\/blocks\/([0-9a-f-]+)$/i);
  if(block&&['POST','DELETE'].includes(request.method)){
    const viewer=await session(request),blocked=block[1];if(!idPattern.test(blocked)||blocked===viewer.id)throw bad('Invalid account.');
    if(request.method==='POST')await sql`with inserted as (insert into public_blocks(blocker_id,blocked_id) values (${viewer.id},${blocked}) on conflict do nothing returning blocker_id), cleanup as (delete from public_follows where (requester_id=${viewer.id} and recipient_id=${blocked}) or (requester_id=${blocked} and recipient_id=${viewer.id})), requests as (delete from public_follow_requests where (requester_id=${viewer.id} and recipient_id=${blocked}) or (requester_id=${blocked} and recipient_id=${viewer.id})) select * from inserted`;
    else await sql`delete from public_blocks where blocker_id=${viewer.id} and blocked_id=${blocked}`;
    return json({blocked:request.method==='POST'});
  }
  return json({error:'Not found'},404);
}
