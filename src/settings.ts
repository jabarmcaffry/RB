import type {Data} from './model';
export type UserSettings={
  theme:'system'|'light'|'dark';readingSize:'normal'|'large';language:'en'|'es'|'fr';
  postAudience:'everyone'|'followers';allowReplies:'everyone'|'following'|'mentioned';
  allowMentions:'everyone'|'following'|'none';allowMessages:'everyone'|'following'|'none';
  allowTags:'everyone'|'following'|'none';mutedWords:string;
  reducedMotion:boolean;personalizeInterests:boolean;notifyInApp:boolean;notifyReplies:boolean;
  notifyLikes:boolean;notifyMentions:boolean;notifyReposts:boolean;notifyFollows:boolean;
  notifyFollowedPosts:boolean;notifyEmail:boolean;notifyPush:boolean;dataSaver:boolean;
  autoplayVideos:boolean;hideSensitiveMedia:boolean;translatePosts:boolean;captions:boolean;
  allowCrawling:boolean;privateAccount:boolean;showActivityStatus:boolean;
  showProfileInRecommendations:boolean;allowSearchByEmail:boolean;showLikeCounts:boolean;
  twoFactorAuth:boolean;loginAlerts:boolean;personalizedAds:boolean;searchHistory:boolean;
  shareAnalytics:boolean;highContrast:boolean;
};
export const defaultSettings:UserSettings={
  theme:'system',readingSize:'normal',language:'en',postAudience:'everyone',allowReplies:'everyone',
  allowMentions:'everyone',allowMessages:'everyone',allowTags:'everyone',mutedWords:'',
  reducedMotion:false,personalizeInterests:true,notifyInApp:true,notifyReplies:true,notifyLikes:true,
  notifyMentions:true,notifyReposts:true,notifyFollows:true,notifyFollowedPosts:true,notifyEmail:true,
  notifyPush:true,dataSaver:false,autoplayVideos:true,hideSensitiveMedia:false,translatePosts:false,
  captions:true,allowCrawling:true,privateAccount:false,showActivityStatus:true,
  showProfileInRecommendations:true,allowSearchByEmail:true,showLikeCounts:true,twoFactorAuth:false,
  loginAlerts:true,personalizedAds:false,searchHistory:true,shareAnalytics:false,highContrast:false
};
export const settingsKey=(data:Data,user=data.current)=>user||'_guest';
export const getSettings=(data:Data,user=data.current):UserSettings=>{
  const settings={...defaultSettings,...data.settings?.[settingsKey(data,user)]};
  delete (settings as UserSettings&{useReadingHistory?:boolean}).useReadingHistory;
  return settings;
};
export const indexingDirective=(data:Data,owner?:string)=>owner&&!getSettings(data,owner).allowCrawling?'noindex, follow':undefined;
export function validSettings(value:unknown):boolean{
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.values(value).every(settings=>!!settings&&typeof settings==='object'&&!Array.isArray(settings)&&Object.entries(settings).every(([key,value])=>{
    if(key==='theme')return ['system','light','dark'].includes(value as string);
    if(key==='readingSize')return ['normal','large'].includes(value as string);
    if(key==='language')return ['en','es','fr'].includes(value as string);
    if(key==='postAudience')return ['everyone','followers'].includes(value as string);
    if(key==='allowReplies')return ['everyone','following','mentioned'].includes(value as string);
    if(key==='allowMentions'||key==='allowMessages'||key==='allowTags')return ['everyone','following','none'].includes(value as string);
    if(key==='mutedWords')return typeof value==='string';
    if(key==='useReadingHistory')return typeof value==='boolean';
    return Object.prototype.hasOwnProperty.call(defaultSettings,key)&&typeof value==='boolean';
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
  return {...data,boosts:(data.boosts||[]).filter(b=>b.user!==user&&!owned.has(b.post)),current:data.current===user?null:data.current,people:data.people.filter(p=>p.id!==user),posts:data.posts.filter(p=>!owned.has(p.id)).map(p=>p.viewDays?{...p,viewDays:Object.fromEntries(Object.entries(p.viewDays).filter(([viewer])=>viewer!==`person:${user}`))}:p),replies:data.replies.filter(r=>!replies.has(r.id)),likes:interactions(data.likes),dislikes:interactions(data.dislikes||{}),saves:Object.fromEntries(Object.entries(data.saves).filter(([id])=>id!==user).map(([id,posts])=>[id,posts.filter(p=>!owned.has(p))])),follows:users(data.follows),blocks:users(data.blocks),preferences:Object.fromEntries(Object.entries(data.preferences||{}).filter(([id])=>id!==user)),settings:Object.fromEntries(Object.entries(data.settings||{}).filter(([id])=>id!==user)),engagement:(data.engagement||[]).filter(e=>e.viewer!==`person:${user}`&&!owned.has(e.post)),reposts:(data.reposts||[]).filter(r=>r.user!==user&&!owned.has(r.id||'')),notices:data.notices.filter(n=>n.user!==user&&n.actor!==user&&!owned.has(n.post)),reports:data.reports.filter(r=>r.user!==user&&!owned.has(r.target)&&!replies.has(r.target))};
}
