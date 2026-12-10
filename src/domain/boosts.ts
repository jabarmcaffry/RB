import type {Data,Post} from './model';
import {normalizedWords} from './search-text';
export type Boost={id:string;post:string;user:string;created:number;days:1|3|7;budgetCents:500|1500|3500;placements:('feed'|'search')[];keywords:string;status:'preview'|'paused'};
export const boostPlans=[{days:1,budgetCents:500},{days:3,budgetCents:1500},{days:7,budgetCents:3500}] as const;
export const boostEnded=(boost:Boost,now=Date.now())=>now>=boost.created+boost.days*86400000;
export const boostContext=(boost:Boost,context:string)=>`boost:${boost.id}:${context}`;
export function validBoosts(value:unknown):value is Boost[]{return Array.isArray(value)&&value.every(b=>b&&typeof b.id==='string'&&typeof b.post==='string'&&typeof b.user==='string'&&Number.isFinite(b.created)&&boostPlans.some(plan=>plan.days===b.days&&plan.budgetCents===b.budgetCents)&&Array.isArray(b.placements)&&b.placements.length>0&&b.placements.length<=2&&b.placements.every((p:unknown)=>p==='feed'||p==='search')&&typeof b.keywords==='string'&&b.keywords.length<=200&&['preview','paused'].includes(b.status));}
export function createBoost(data:Data,post:string,plan:number,placements:Boost['placements'],keywords:string,now=Date.now(),id:string=crypto.randomUUID()):Data{
 const choice=boostPlans[plan],owner=data.current;
 if(!choice||!owner||!data.posts.some(p=>p.id===post&&p.author===owner))return data;
 const boost:Boost={id,post,user:owner,created:now,...choice,placements:[...new Set(placements)],keywords:keywords.trim(),status:'preview'};
 if(!validBoosts([boost]))return data;
 return {...data,boosts:[...(data.boosts||[]).map(b=>b.user===owner&&b.post===post?{...b,status:'paused' as const}:b),boost]};
}
export function toggleBoost(data:Data,id:string,now=Date.now()):Data{
 const boost=data.boosts?.find(b=>b.id===id&&b.user===data.current);
 if(!boost||boostEnded(boost,now)||!data.posts.some(p=>p.id===boost.post&&p.author===data.current))return data;
 return {...data,boosts:data.boosts!.map(b=>b.id===id?{...b,status:b.status==='preview'?'paused':'preview'}:boost.status==='paused'&&b.post===boost.post?{...b,status:'paused'}:b)};
}
export function sponsoredEntries(data:Data,posts:Post[],surface:'feed'|'search',query='',now=Date.now()):{post:Post;boost?:Boost}[]{
 const visible=posts.filter(p=>!data.current||!(data.blocks[data.current]||[]).includes(p.author));
 const byId=new Map(visible.map(p=>[p.id,p])),used=new Set<string>();
 const queryWords=normalizedWords(query);
 const boosts=(data.boosts||[]).filter(b=>b.status==='preview'&&!boostEnded(b,now)&&b.placements.includes(surface)).sort((a,b)=>b.created-a.created||a.id.localeCompare(b.id)).filter(b=>{
  const post=byId.get(b.post);
  if(!post||post.author!==b.user||used.has(post.id)||(data.current&&data.dislikes?.[post.id]?.includes(data.current)))return false;
  // Search eligibility comes from the organic result set, then topic targeting.
  if(surface==='search'&&b.keywords.trim()&&!normalizedWords(b.keywords).some(t=>queryWords.includes(t)))return false;
  used.add(post.id);return true;
 }).slice(0,2);
 const promoted=new Set(boosts.map(b=>b.post)),organic=visible.filter(p=>!promoted.has(p.id));
 const result:{post:Post;boost?:Boost}[]=organic.map(post=>({post}));
 boosts.forEach((boost,index)=>result.splice(Math.min(3+index*8,result.length),0,{post:byId.get(boost.post)!,boost}));
 return result;
}
