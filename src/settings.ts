import type {Data} from './model';
export type PostAudience='everyone'|'followers'|'private';
export type UserSettings={
  theme:'system'|'light'|'dark';readingSize:'normal'|'large';
  reducedMotion:boolean;personalizeInterests:boolean;followingFeed:boolean;notifyReplies:boolean;
  notifyFollowedPosts:boolean;notifyLikes:boolean;notifyMentions:boolean;notifyReposts:boolean;notifyFollows:boolean;notifyEmail:boolean;notifyPush:boolean;loginAlerts:boolean;
  dataSaver:boolean;autoplayVideos:boolean;mutedWords:string;allowCrawling:boolean;
  postAudience:PostAudience;allowReplies:'everyone'|'following'|'mentioned';allowMentions:'everyone'|'following'|'none';privateAccount:boolean;
};
export const defaultSettings:UserSettings={
  theme:'system',readingSize:'normal',reducedMotion:false,
  personalizeInterests:true,followingFeed:false,notifyReplies:true,notifyFollowedPosts:true,notifyLikes:true,notifyMentions:true,
  notifyReposts:true,notifyFollows:true,notifyEmail:false,notifyPush:false,loginAlerts:false,dataSaver:false,autoplayVideos:true,mutedWords:'',allowCrawling:true,
  postAudience:'everyone',allowReplies:'everyone',allowMentions:'everyone',privateAccount:false
};
export const settingsKey=(data:Data,user=data.current)=>user||'_guest';
export const getSettings=(data:Data,user=data.current):UserSettings=>{
  const stored=data.settings?.[settingsKey(data,user)]||{};
  const settings=Object.fromEntries(Object.entries({...defaultSettings,...stored}).filter(([key])=>Object.hasOwn(defaultSettings,key))) as UserSettings;
  if(user&&user===data.current){
    if(data.personalizationRestricted??data.activityRestricted)settings.personalizeInterests=false;
    if(data.autoplayRestricted)settings.autoplayVideos=false;
  }
  return settings;
};
export const indexingDirective=(data:Data,owner?:string,post?:Data['posts'][number])=>post?.searchOnly||post?.audience==='private'?'noindex, nofollow, noimageindex':owner&&(!getSettings(data,owner).allowCrawling||getSettings(data,owner).privateAccount||post?.audience==='followers')?'noindex, follow':undefined;
export function canViewPostAudience(data:Data,post:Data['posts'][number],viewer=data.current){
  if(post.author===viewer)return true;
  if(post.audience==='private')return false;
  if(post.audience!=='followers'&&!getSettings(data,post.author).privateAccount)return true;
  return !!viewer&&(data.follows[viewer]||[]).includes(post.author)&&
    (post.audience!=='followers'||(data.follows[post.author]||[]).includes(viewer));
}
function compileMutedWords(mutedWords:string):RegExp[]{
  return mutedWords.split(/\r?\n/u).map(word=>word.trim().normalize('NFKC').toLowerCase()).filter(Boolean)
    .map(word=>new RegExp(`(^|[^\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&')}([^\\p{L}\\p{N}]|$)`,'u'));
}
function matchesMutedWords(text:string,matchers:RegExp[]):boolean{
  const normalized=text.normalize('NFKC').toLowerCase();
  return matchers.some(matcher=>matcher.test(normalized));
}
export function containsMutedWords(text:string,mutedWords:string):boolean{
  return matchesMutedWords(text,compileMutedWords(mutedWords));
}
export function filterMutedContent(data:Data,mutedWords:string):Data{
  const matchers=compileMutedWords(mutedWords);
  const viewer=data.current;
  const byId=new Map(data.posts.map(post=>[post.id,post]));
  const canViewPost=(post:Data['posts'][number])=>{
    const visited=new Set<string>();
    let current:Data['posts'][number]|undefined=post;
    while(current&&!visited.has(current.id)){
      if(matchesMutedWords(current.text,matchers)||(viewer&&((data.blocks[viewer]||[]).includes(current.author)||(data.blocks[current.author]||[]).includes(viewer))))return false;
      if(!canViewPostAudience(data,current,viewer))return false;
      visited.add(current.id);
      if(current.quotedReply){
        const reply=current.quotedReplyData||data.replies.find(reply=>reply.id===current!.quotedReply);
        if(!reply||getSettings(data,reply.author).privateAccount||matchesMutedWords(reply.text,matchers)||(viewer&&((data.blocks[viewer]||[]).includes(reply.author)||(data.blocks[reply.author]||[]).includes(viewer))))return false;
        current=byId.get(reply.post);
      }else current=current.quotedPost?byId.get(current.quotedPost):undefined;
    }
    return true;
  };
  if(!matchers.length&&data.posts.every(canViewPost))return data;
  const posts=data.posts.filter(canViewPost);
  const available=new Set(posts.map(post=>post.id));
  return {...data,posts,replies:data.replies.filter(reply=>available.has(reply.post)&&!matchesMutedWords(reply.text,matchers))};
}
function includesMention(text:string,username:string):boolean{
  return new RegExp(`(^|[^\\p{L}\\p{N}_])@${username.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&')}(?![\\p{L}\\p{N}_])`,'iu').test(text);
}
export function mentionsInText(data:Data,text:string):string[]{
  return data.people.filter(person=>includesMention(text,person.username)).map(person=>person.id);
}
export function canMentionUser(data:Data,actor:string,recipient:string):boolean{
  if(actor===recipient)return true;
  const setting=getSettings(data,recipient).allowMentions;
  return setting==='everyone'||(setting==='following'&&(data.follows[recipient]||[]).includes(actor));
}
export function canReplyToPost(data:Data,post:Data['posts'][number],actor:string):boolean{
  if(post.audience==='private')return actor===post.author;
  const setting=getSettings(data,post.author).allowReplies;
  if(setting==='everyone'||actor===post.author)return true;
  if(setting==='following')return (data.follows[post.author]||[]).includes(actor);
  const actorUsername=data.people.find(person=>person.id===actor)?.username;
  return !!actorUsername&&includesMention(post.text,actorUsername);
}
export function notificationsEnabled(data:Data,user:string,kind:'reply'|'post'|'like'|'mention'|'repost'|'follow'):boolean{
  const settings=getSettings(data,user);
  return kind==='reply'?settings.notifyReplies:
    kind==='post'?settings.notifyFollowedPosts:
    kind==='like'?settings.notifyLikes:
    kind==='mention'?settings.notifyMentions:
    kind==='repost'?settings.notifyReposts:settings.notifyFollows;
}
const legacySettings=new Set([
  'useReadingHistory','language','postAudience','allowReplies','allowMentions','allowMessages','allowTags',
  'notifyInApp','notifyLikes','notifyMentions','notifyReposts','notifyFollows','notifyEmail','notifyPush',
  'hideSensitiveMedia','translatePosts','captions','privateAccount','showActivityStatus',
  'showProfileInRecommendations','allowSearchByEmail','showLikeCounts','twoFactorAuth','loginAlerts',
  'personalizedAds','searchHistory','shareAnalytics','highContrast'
]);
export function validSettings(value:unknown):boolean{
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.values(value).every(settings=>!!settings&&typeof settings==='object'&&!Array.isArray(settings)&&Object.entries(settings).every(([key,value])=>{
    if(key==='theme')return ['system','light','dark'].includes(value as string);
    if(key==='readingSize')return ['normal','large'].includes(value as string);
    if(key==='language')return ['en','es','fr'].includes(value as string);
    if(key==='postAudience')return ['everyone','followers','private'].includes(value as string);
    if(key==='allowReplies')return ['everyone','following','mentioned'].includes(value as string);
    if(key==='allowMentions')return ['everyone','following','none'].includes(value as string);
    if(key==='allowMessages'||key==='allowTags')return ['everyone','following','none'].includes(value as string);
    if(key==='mutedWords')return typeof value==='string';
    return (Object.hasOwn(defaultSettings,key)||legacySettings.has(key))&&typeof value==='boolean';
  }));
}
export function updateSettings(data:Data,patch:Partial<UserSettings>):Data{
  const key=settingsKey(data),settings={...data.settings,[key]:{...getSettings(data),...patch}};
  return validSettings(settings)?{...data,settings}:data;
}
export function clearFeedActivity(data:Data):Data{
  if(!data.current)return data;
  return {...data,engagement:(data.engagement||[]).filter(e=>e.viewer!==`person:${data.current}`)};
}
export function removeProfile(data:Data,user:string):Data{
  if(!data.people.some(p=>p.id===user&&!p.sample))return data;
  const owned=new Set(data.posts.filter(p=>p.author===user).map(p=>p.id));
  const replies=new Set(data.replies.filter(r=>owned.has(r.post)||r.author===user).map(r=>r.id));
  const interactions=(map:Record<string,string[]>)=>Object.fromEntries(Object.entries(map).filter(([id])=>!owned.has(id)&&!replies.has(id)).map(([id,users])=>[id,users.filter(u=>u!==user)]));
  const users=(map:Record<string,string[]>)=>Object.fromEntries(Object.entries(map).filter(([id])=>id!==user).map(([id,ids])=>[id,ids.filter(id=>id!==user)]));
  return {...data,followRequests:(data.followRequests||[]).filter(request=>request.requester!==user&&request.recipient!==user),boosts:(data.boosts||[]).filter(b=>b.user!==user&&!owned.has(b.post)),current:data.current===user?null:data.current,people:data.people.filter(p=>p.id!==user),posts:data.posts.filter(p=>!owned.has(p.id)).map(p=>p.viewDays?{...p,viewDays:Object.fromEntries(Object.entries(p.viewDays).filter(([viewer])=>viewer!==`person:${user}`))}:p),replies:data.replies.filter(r=>!replies.has(r.id)),likes:interactions(data.likes),dislikes:interactions(data.dislikes||{}),saves:Object.fromEntries(Object.entries(data.saves).filter(([id])=>id!==user).map(([id,posts])=>[id,posts.filter(p=>!owned.has(p))])),follows:users(data.follows),blocks:users(data.blocks),preferences:Object.fromEntries(Object.entries(data.preferences||{}).filter(([id])=>id!==user)),settings:Object.fromEntries(Object.entries(data.settings||{}).filter(([id])=>id!==user)),engagement:(data.engagement||[]).filter(e=>e.viewer!==`person:${user}`&&!owned.has(e.post)),reposts:(data.reposts||[]).filter(r=>r.user!==user&&!owned.has(r.id||'')),notices:data.notices.filter(n=>n.user!==user&&n.actor!==user&&!owned.has(n.post)),reports:data.reports.filter(r=>r.user!==user&&!owned.has(r.target)&&!replies.has(r.target))};
}
