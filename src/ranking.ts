import {getSettings} from './settings';
import type {Data, Post} from './model';

export type Engagement = {post:string;viewer:string;context:string;kind:'impression'|'click'|'read'|'share';at:number;position?:number};
export const normalizedWords=(text:string):string[]=>text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
export const searchContext=(query:string)=>`search:${normalizedWords(query).join(' ')}`;
const DAY=86_400_000;
const bounded=(n:number,scale:number)=>Math.max(0,n)/(Math.max(0,n)+scale);
export function validEngagement(value:unknown):value is Engagement[]{
  return Array.isArray(value)&&value.length<=5000&&value.every(e=>e&&typeof e.post==='string'&&typeof e.viewer==='string'&&typeof e.context==='string'&&e.context.length<=500&&['impression','click','read','share'].includes(e.kind)&&Number.isFinite(e.at)&&(e.position===undefined||(Number.isSafeInteger(e.position)&&e.position>=0)));
}
// A viewer can contribute each signal once per post/context/UTC day. Retain a
// bounded recent window rather than growing local storage forever.
export function recordEngagement(data:Data,event:Engagement):Data{
  if(!event.viewer||!data.posts.some(p=>p.id===event.post)||!validEngagement([event]))return data;
  const day=Math.floor(event.at/DAY);
  const events=(data.engagement||[]).filter(e=>e.at>=event.at-90*DAY);
  if(events.some(e=>e.post===event.post&&e.viewer===event.viewer&&e.context===event.context&&e.kind===event.kind&&Math.floor(e.at/DAY)===day))return data;
  if(event.kind==='click'&&!events.some(e=>e.post===event.post&&e.viewer===event.viewer&&e.context===event.context&&e.kind==='impression'&&Math.floor(e.at/DAY)===day))return data;
  if(event.kind==='read'&&!events.some(e=>e.post===event.post&&e.viewer===event.viewer&&e.context===event.context&&e.kind==='click'&&Math.floor(e.at/DAY)===day))return data;
  return {...data,engagement:[...events,event].slice(-5000)};
}
export function votePost(data:Data,id:string,user:string,direction:'like'|'dislike'):Data{
  if(!data.posts.some(p=>p.id===id)||!data.people.some(p=>p.id===user))return data;
  const positive=new Set(data.likes[id]||[]),negative=new Set(data.dislikes?.[id]||[]);
  const selected=direction==='like'?positive:negative,other=direction==='like'?negative:positive;
  if(selected.has(user))selected.delete(user);else selected.add(user);
  other.delete(user);
  return {...data,likes:{...data.likes,[id]:[...positive]},dislikes:{...data.dislikes,[id]:[...negative]}};
}
// Length-adaptive interest proxy, not a claim that someone understood the post.
export function readingThresholdMs(post:Post,quoted?:Post):number{
  const wordCount=normalizedWords(post.text+' '+(quoted?.text||'')).length;
  const media=post.attachment||quoted?.attachment;
  return Math.round(Math.min(45,Math.max(media?15:8,6+wordCount/9))*1000);
}
type Observation={post:string;viewer:string;position:number;at:number;click:boolean;read:boolean};
const bucket=(position=0)=>Math.min(3,Math.floor(position/3));
const decay=(at:number,now:number,halfLife=14)=>Math.pow(2,-Math.max(0,now-at)/(halfLife*DAY));
export function interactionSignal(data:Data,id:string,context:string,now=Date.now()):number{
  // One visitor has one effective observation per post/context in the window.
  // Repeated days must not make one enthusiastic visitor look like a crowd.
  const daily=new Map<string,Observation>();
  const authors=new Map(data.posts.map(p=>[p.id,p.author]));
  const keyOf=(e:Engagement)=>JSON.stringify([e.post,e.viewer,Math.floor(e.at/DAY)]);
  const recent=(data.engagement||[]).filter(e=>e.at>=now-30*DAY&&e.at<=now&&e.context===context&&e.viewer!==`person:${authors.get(e.post)}`);
  for(const e of recent.filter(e=>e.kind==='impression')){
    const key=keyOf(e);
    const previous=daily.get(key);
    if(!previous||e.at>previous.at)daily.set(key,{post:e.post,viewer:e.viewer,position:e.position||0,at:e.at,click:false,read:false});
  }
  for(const e of recent){
    const o=daily.get(keyOf(e));
    // Pair feedback to an exposed day; orphan events are ignored.
    if(o){
      if(e.kind==='click')o.click=true;
      if(e.kind==='read')o.read=true;
    }
  }
  const observations=new Map<string,Observation>();
  const level=(o:{click:boolean;read:boolean})=>o.click?(o.read?2:1):0;
  for(const o of daily.values()){
    const key=JSON.stringify([o.post,o.viewer]),previous=observations.get(key);
    if(!previous||level(o)>level(previous)||(level(o)===level(previous)&&o.at>previous.at))observations.set(key,o);
  }
  const own=[...observations.values()].filter(o=>o.post===id);
  if(!own.length)return 0;
  let impressions=0,clicks=0,reads=0,expected=0;
  const pools=Array.from({length:4},()=>({impressions:0,qualified:0}));
  for(const o of observations.values()){
    if(o.post===id)continue; // Candidate cannot define its own baseline.
    const w=decay(o.at,now),pool=pools[bucket(o.position)];
    pool.impressions+=w;pool.qualified+=w*(o.click?(o.read?1:.25):0);
  }
  for(const o of own){
    const w=decay(o.at,now),pool=pools[bucket(o.position)];
    impressions+=w;clicks+=o.click?w:0;reads+=o.click&&o.read?w:0;
    expected+=w*(pool.qualified+1)/(pool.impressions+10);
  }
  // A click alone gets only a quarter of the credit of a qualified read.
  // Shrink noisy samples; short visits do not become strong positive feedback.
  const qualified=.25*clicks+.75*reads;
  const ctrLift=(qualified-expected)/(impressions+10);
  const readLift=(reads-.35*clicks)/(clicks+5);
  return Math.max(-1,Math.min(1,.7*ctrLift+.3*readLift));
}
export function postSignals(data:Data,post:Post,context:string,now=Date.now()){
  const positives=new Set((data.likes[post.id]||[]).filter(user=>user!==post.author)).size;
  const negatives=new Set((data.dislikes?.[post.id]||[]).filter(user=>user!==post.author)).size;
  const votes=(positives-negatives)/(positives+negatives+8);
  // One person's save + share + repost is one supporter, not three people.
  const supporters=new Set(Object.entries(data.saves).filter(([user,ids])=>user!==post.author&&ids.includes(post.id)).map(([user])=>`person:${user}`));
  for(const e of data.engagement||[])if(e.post===post.id&&e.kind==='share'&&e.at>=now-30*DAY&&e.at<=now&&e.viewer!==`person:${post.author}`)supporters.add(e.viewer);
  for(const r of data.reposts||[])if(r.post===post.id&&r.user!==post.author)supporters.add(`person:${r.user}`);
  const discussion=new Set(data.replies.filter(r=>r.post===post.id&&r.author!==post.author&&r.created>=now-7*DAY).map(r=>r.author)).size;
  return {freshness:Math.pow(2,-Math.max(0,now-post.created)/(7*DAY)),votes,commitment:bounded(supporters.size,8),discussion:bounded(discussion,6),interaction:interactionSignal(data,post.id,context,now)};
}
export function searchMultiplier(data:Data,post:Post,queryTokens:string[],context:string,now=Date.now()){
  const opening=new Set(normalizedWords(post.text).slice(0,40));
  const openingCoverage=queryTokens.filter(t=>opening.has(t)).length/Math.max(1,queryTokens.length);
  const s=postSignals(data,post,context,now);
  const timely=queryTokens.some(t=>['today','latest','recent','recently','news','now','breaking','updates'].includes(t));
  // Timeless research gets less freshness pressure than explicit current queries.
  return 1+.06*openingCoverage+(timely?.04:.02)*s.freshness+.05*s.votes+.05*s.commitment+.04*s.discussion+.04*s.interaction;
}
const common=new Set('a an the is it for of to in and or i me my do does how what why are was you your with can about that this they their have has had on as at be but not from we so just like'.split(' '));
const topicWords=(text:string)=>[...new Set(normalizedWords(text).filter(w=>w.length>2&&!common.has(w)))];
export function personalizedFeed(data:Data,now=Date.now()):Post[]{
  const preferences=getSettings(data);
  const user=data.current,viewer=user?`person:${user}`:undefined;
  const blocked=new Set(user?data.blocks[user]||[]:[]),followed=new Set((user?data.follows[user]||[]:[]).filter(id=>!blocked.has(id)));
  const posts=data.posts.filter(p=>!blocked.has(p.author));
  const interests=new Map<string,number>();
  const textOf=(p:Post)=>p.text+' '+(data.posts.find(q=>q.id===p.quotedPost&&!blocked.has(q.author))?.text||'');
  const tokenSets=new Map(posts.map(p=>[p.id,new Set(topicWords(textOf(p)))]));
  const frequencies=new Map<string,number>();
  for(const tokens of tokenSets.values())for(const t of tokens)frequencies.set(t,(frequencies.get(t)||0)+1);
  const vectors=new Map(posts.map(p=>{
    const entries=[...tokenSets.get(p.id)!].map(t=>[t,Math.log(1+posts.length/(1+(frequencies.get(t)||0)))] as const);
    const norm=Math.sqrt(entries.reduce((sum,[,v])=>sum+v*v,0))||1;
    return [p.id,new Map(entries.map(([t,v])=>[t,v/norm]))] as const;
  }));
  for(const p of posts){
    let weight=user&&data.likes[p.id]?.includes(user)?2:0;
    // Disagreement with a post is not an instruction to hide its entire topic.
    if(user&&data.saves[user]?.includes(p.id))weight+=3;
    if(user&&data.reposts?.some(r=>r.user===user&&r.post===p.id))weight+=3;
    for(const kind of ['read','share'] as const){
      if(kind==='read'&&!preferences.useReadingHistory)continue;
      const latest=(data.engagement||[]).filter(e=>e.post===p.id&&e.viewer===viewer&&e.kind===kind&&e.at<=now).reduce((at,e)=>Math.max(at,e.at),0);
      if(latest)weight+=(kind==='share'?2:1)*decay(latest,now,30);
    }
    for(const [token,value] of vectors.get(p.id)!)interests.set(token,(interests.get(token)||0)+weight*value);
  }
  const interestNorm=Math.sqrt([...interests.values()].reduce((sum,v)=>sum+v*v,0))||1;
  const candidates=posts.map(post=>{
    const affinity=preferences.personalizeInterests?Math.min(1,[...vectors.get(post.id)!].reduce((sum,[t,v])=>sum+v*(interests.get(t)||0),0)/interestNorm):0;
    const connected=user&&followed.has(post.author)&&data.follows[post.author]?.includes(user);
    const friendEndorsement=[...followed].some(friend=>friend!==post.author&&(data.likes[post.id]?.includes(friend)||data.reposts?.some(r=>r.user===friend&&r.post===post.id)));
    const s=postSignals(data,post,'feed',now);
    const quality=.15*s.votes+.15*s.commitment+.1*s.discussion+.1*s.interaction;
    const seen=(data.engagement||[]).filter(e=>e.post===post.id&&e.viewer===viewer&&e.context==='feed'&&e.kind==='impression'&&e.at<=now&&e.at>=now-7*DAY);
    const fatigue=.1*bounded(new Set(seen.map(e=>Math.floor(e.at/DAY))).size,2);
    return {post,score:.3*s.freshness+.35*affinity+(followed.has(post.author)?.25:0)+(connected?.05:0)+(friendEndorsement?.1:0)+quality-fatigue-(user&&data.dislikes?.[post.id]?.includes(user)?.7:0),discovery:!followed.has(post.author)&&affinity<=.05&&!(user&&data.dislikes?.[post.id]?.includes(user))};
  }).sort((a,b)=>b.score-a.score||b.post.created-a.post.created||a.post.id.localeCompare(b.post.id));
  const result:Post[]=[];
  while(candidates.length){
    // Every fifth slot leaves room for fresh discovery. Avoid three consecutive
    // posts from one author when an alternative is available.
    const previous=result.at(-1)?.author,repeat=result.length>=2&&previous===result.at(-2)?.author;
    const allowed=(p:Post)=>!repeat||p.author!==previous;
    const bestAllowed=candidates.find(c=>allowed(c.post))||candidates[0];
    const similar=(a:Post,b:Post)=>{
      if((a.quotedPost||a.id)===(b.quotedPost||b.id))return 1;
      const left=tokenSets.get(a.id)!,right=tokenSets.get(b.id)!;
      const intersection=[...left].filter(t=>right.has(t)).length;
      return intersection/Math.max(1,new Set([...left,...right]).size);
    };
    const pool=candidates.map((c,index)=>({c,index})).filter(({c})=>allowed(c.post)&&c.score>=bestAllowed.score-.35);
    const discovery=result.length%5===4?pool.filter(({c})=>c.discovery):[];
    const choices=discovery.length?discovery:pool;
    const adjusted=({c}:typeof pool[number])=>c.score-.12*Math.max(0,...result.slice(-4).map(p=>similar(c.post,p)));
    choices.sort((a,b)=>adjusted(b)-adjusted(a)||a.index-b.index);
    const index=choices[0]?.index??0;
    result.push(candidates.splice(index,1)[0].post);
  }
  return result;
}
