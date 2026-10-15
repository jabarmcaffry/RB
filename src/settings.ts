import type {Data} from './model';
export type UserSettings={theme:'system'|'light'|'dark';readingSize:'normal'|'large';reducedMotion:boolean;personalizeInterests:boolean;useReadingHistory:boolean;notifyReplies:boolean;notifyFollowedPosts:boolean;dataSaver:boolean;allowCrawling:boolean};
export const defaultSettings:UserSettings={theme:'system',readingSize:'normal',reducedMotion:false,personalizeInterests:true,useReadingHistory:true,notifyReplies:true,notifyFollowedPosts:true,dataSaver:false,allowCrawling:true};
export const settingsKey=(data:Data,user=data.current)=>user||'_guest';
export const getSettings=(data:Data,user=data.current):UserSettings=>({...defaultSettings,...data.settings?.[settingsKey(data,user)]});
export const indexingDirective=(data:Data,owner?:string)=>owner&&!getSettings(data,owner).allowCrawling?'noindex, follow':undefined;
export function validSettings(value:unknown):boolean{
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.values(value).every(settings=>!!settings&&typeof settings==='object'&&!Array.isArray(settings)&&Object.entries(settings).every(([key,value])=>key==='theme'?['system','light','dark'].includes(value as string):key==='readingSize'?['normal','large'].includes(value as string):Object.prototype.hasOwnProperty.call(defaultSettings,key)&&typeof value==='boolean'));
}
export function updateSettings(data:Data,patch:Partial<UserSettings>):Data{
  const key=settingsKey(data),settings={...data.settings,[key]:{...data.settings?.[key],...patch}};
  return validSettings(settings)?{...data,settings}:data;
}
export function clearReadingActivity(data:Data):Data{
  if(!data.current)return data;
  return {...data,engagement:(data.engagement||[]).filter(e=>e.viewer!==`person:${data.current}`||e.kind!=='read')};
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
