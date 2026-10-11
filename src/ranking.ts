import type {Data, Post} from './model';

export type Engagement = {post:string;viewer:string;context:string;kind:'impression'|'click'|'read'|'share';at:number;position?:number};
export const normalizedWords=(text:string)=>text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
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
const bucket=(position=0)=>Math.min(3,Math.floor(position/3));
export function interactionSignal(data:Data,id:string,context:string,now=Date.now()):number{
  const recent=(data.engagement||[]).filter(e=>e.at>=now-30*DAY&&e.context===context);
  const impressions=recent.filter(e=>e.kind==='impression'&&e.post===id);
  const clicks=recent.filter(e=>e.kind==='click'&&e.post===id);
  // Compare CTR to results seen at similar positions, with a ten-impression
  // prior. Small samples stay near neutral instead of jumping to 100% CTR.
  let expected=0;
  for(const e of impressions){
    const group=recent.filter(x=>bucket(x.position)===bucket(e.position));
    expected+=(group.filter(x=>x.kind==='click').length+2)/(group.filter(x=>x.kind==='impression').length+10);
  }
  const ctrLift=(clicks.length-expected)/(impressions.length+10);
  const readCount=recent.filter(e=>e.kind==='read'&&e.post===id).length;
  const readLift=(readCount-.35*clicks.length)/(clicks.length+5);
  return Math.max(-1,Math.min(1,ctrLift*2+readLift));
}
export function postSignals(data:Data,post:Post,context:string,now=Date.now()){
  const positives=new Set(data.likes[post.id]||[]).size;
  const negatives=new Set(data.dislikes?.[post.id]||[]).size;
  const votes=(positives-negatives)/(positives+negatives+8);
  const saves=Object.values(data.saves).filter(ids=>ids.includes(post.id)).length;
  const shares=new Set((data.engagement||[]).filter(e=>e.post===post.id&&e.kind==='share'&&e.at>=now-30*DAY).map(e=>e.viewer)).size;
  const reposts=new Set((data.reposts||[]).filter(r=>r.post===post.id).map(r=>r.user)).size;
  const discussion=new Set(data.replies.filter(r=>r.post===post.id&&r.author!==post.author&&r.created>=now-7*DAY).map(r=>r.author)).size;
  return {freshness:Math.pow(2,-Math.max(0,now-post.created)/(7*DAY)),votes,commitment:bounded(saves+shares+reposts,8),discussion:bounded(discussion,6),interaction:interactionSignal(data,post.id,context,now)};
}
export function searchMultiplier(data:Data,post:Post,queryTokens:string[],context:string,now=Date.now()){
  const opening=new Set(normalizedWords(post.text).slice(0,40));
  const openingCoverage=queryTokens.filter(t=>opening.has(t)).length/Math.max(1,queryTokens.length);
  const s=postSignals(data,post,context,now);
  // Opening <= 6%; other positive signals <= 22%, negative feedback <= 9%.
  return 1+.06*openingCoverage+.04*s.freshness+.05*s.votes+.05*s.commitment+.04*s.discussion+.04*s.interaction;
}
const common=new Set('a an the is it for of to in and or i me my do does how what why are was you your with can about that this they their have has had on as at be but not from we so just like'.split(' '));
const topicWords=(text:string)=>[...new Set(normalizedWords(text).filter(w=>w.length>2&&!common.has(w)))];
export function personalizedFeed(data:Data,now=Date.now()):Post[]{
  const user=data.current,viewer=user?`person:${user}`:undefined;
  const blocked=new Set(user?data.blocks[user]||[]:[]),followed=new Set((user?data.follows[user]||[]:[]).filter(id=>!blocked.has(id)));
  const posts=data.posts.filter(p=>!blocked.has(p.author));
  const interests=new Map<string,number>();
  const textOf=(p:Post)=>p.text+' '+(data.posts.find(q=>q.id===p.quotedPost&&!blocked.has(q.author))?.text||'');
  for(const p of posts){
    let weight=user&&data.likes[p.id]?.includes(user)?2:0;
    if(user&&data.dislikes?.[p.id]?.includes(user))weight-=3;
    if(user&&data.saves[user]?.includes(p.id))weight+=3;
    if(user&&data.reposts?.some(r=>r.user===user&&r.post===p.id))weight+=3;
    for(const e of data.engagement||[]){
      if(e.post!==p.id||e.viewer!==viewer||!['read','share'].includes(e.kind))continue;
      weight+=(e.kind==='share'?2:1)*Math.pow(2,-Math.max(0,now-e.at)/(30*DAY));
    }
    const tokens=topicWords(textOf(p));
    for(const token of tokens)interests.set(token,(interests.get(token)||0)+weight/Math.sqrt(Math.max(1,tokens.length)));
  }
  const maxInterest=Math.max(1,...[...interests.values()].map(Math.abs));
  const candidates=posts.map(post=>{
    const tokens=topicWords(textOf(post));
    const affinity=Math.max(-1,Math.min(1,tokens.reduce((sum,t)=>sum+(interests.get(t)||0),0)/(Math.sqrt(Math.max(1,tokens.length))*maxInterest)));
    const connected=user&&followed.has(post.author)&&data.follows[post.author]?.includes(user);
    const friendEndorsement=[...followed].some(friend=>data.likes[post.id]?.includes(friend)||data.saves[friend]?.includes(post.id)||data.reposts?.some(r=>r.user===friend&&r.post===post.id));
    const s=postSignals(data,post,'feed',now);
    const quality=.15*s.votes+.15*s.commitment+.1*s.discussion+.1*s.interaction;
    return {post,score:.3*s.freshness+.35*affinity+(followed.has(post.author)?.25:0)+(connected?.05:0)+(friendEndorsement?.1:0)+quality-(user&&data.dislikes?.[post.id]?.includes(user)?.7:0),discovery:!followed.has(post.author)&&affinity<=.05};
  }).sort((a,b)=>b.score-a.score||b.post.created-a.post.created||a.post.id.localeCompare(b.post.id));
  const result:Post[]=[];
  while(candidates.length){
    // Every fifth slot leaves room for fresh discovery. Avoid three consecutive
    // posts from one author when an alternative is available.
    const previous=result.at(-1)?.author,repeat=result.length>=2&&previous===result.at(-2)?.author;
    const allowed=(p:Post)=>!repeat||p.author!==previous;
    let index=result.length%5===4?candidates.findIndex(c=>c.discovery&&allowed(c.post)):-1;
    if(index<0)index=candidates.findIndex(c=>allowed(c.post));
    if(index<0)index=0;
    result.push(candidates.splice(index,1)[0].post);
  }
  return result;
}
