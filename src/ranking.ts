import {getSettings} from './settings';
import {postGroups,isSearchOnly,type Data,type Post} from './model';

export type Engagement = {post:string;viewer:string;context:string;kind:'impression'|'click'|'read'|'share'|'dwell';at:number;position?:number;durationMs?:number};
export const normalizedWords=(text:string):string[]=>text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
export const searchContext=(query:string)=>`search:${normalizedWords(query).join(' ')}`;
const DAY=86_400_000;
const bounded=(n:number,scale:number)=>Math.max(0,n)/(Math.max(0,n)+scale);
export function validEngagement(value:unknown):value is Engagement[]{
  return Array.isArray(value)&&value.length<=5000&&value.every(e=>e&&typeof e.post==='string'&&typeof e.viewer==='string'&&typeof e.context==='string'&&e.context.length<=500&&['impression','click','read','share','dwell'].includes(e.kind)&&Number.isFinite(e.at)&&(e.position===undefined||(Number.isSafeInteger(e.position)&&e.position>=0))&&(e.kind==='dwell'?Number.isSafeInteger(e.durationMs)&&e.durationMs!>=1000:e.durationMs===undefined));
}
// A viewer can contribute each signal once per post/context/UTC day. Retain a
// bounded recent window rather than growing local storage forever.
export function recordEngagement(data:Data,event:Engagement):Data{
  if(event.viewer===`person:${data.current}`&&(data.activityRestricted||(data.analyticsRestricted&&!getSettings(data).personalizeInterests)))return data;
  if(!event.viewer||!data.posts.some(p=>p.id===event.post)||!validEngagement([event]))return data;
  const day=Math.floor(event.at/DAY);
  const events=(data.engagement||[]).filter(e=>e.at>=event.at-90*DAY);
  const existing=events.find(e=>e.post===event.post&&e.viewer===event.viewer&&e.context===event.context&&e.kind===event.kind&&Math.floor(e.at/DAY)===day);
  if(existing){
    if(event.kind!=='dwell'||(event.durationMs||0)<(existing.durationMs||0))return data;
    return {...data,engagement:events.map(e=>e===existing?{...e,durationMs:event.durationMs,at:event.at}:e)};
  }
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
  const wordCount=normalizedWords(post.text+' '+(quoted?.text||post.quotedReplyData?.text||'')).length;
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
  const positives=post.serverBacked&&post.serverRankingLikeCount!==undefined?Math.max(0,post.serverRankingLikeCount):new Set((data.likes[post.id]||[]).filter(user=>user!==post.author)).size;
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
const contentText=(post:Post)=>postGroups(post).filter(group=>group.type==='text').map(group=>group.text).join(' ');
const lengthGroup=(post:Post)=>{const count=normalizedWords(contentText(post)).length;return count<=80?'short':count<=240?'medium':'long';};
const mediaGroup=(post:Post)=>{
  const groups=postGroups(post),hasText=groups.some(group=>group.type==='text');
  const kinds=new Set(groups.flatMap(group=>group.type==='media'?group.attachments.map(item=>item.kind):[]));
  const hasImage=kinds.has('image'),hasVideo=kinds.has('video');
  if(hasImage&&hasVideo)return hasText?'text-image-video':'image-video';
  if(hasImage)return hasText?'text-image':'image';
  if(hasVideo)return hasText?'text-video':'video';
  return 'text';
};
export function personalizedFeed(data:Data,now=Date.now()):Post[]{
  const preferences=getSettings(data);
  const user=data.current,viewer=user?`person:${user}`:undefined;
  const blocked=new Set(user?data.blocks[user]||[]:[]),followed=new Set((user?data.follows[user]||[]:[]).filter(id=>!blocked.has(id)));
  const posts=data.posts.filter(p=>!isSearchOnly(data,p)&&!blocked.has(p.author));
  if(data.personalizationRestricted)return [...posts].sort((a,b)=>b.created-a.created||a.id.localeCompare(b.id));
  const interests=new Map<string,number>();
  const textOf=(p:Post)=>p.text+' '+(data.posts.find(q=>q.id===p.quotedPost&&!blocked.has(q.author))?.text||'')+' '+((data.replies.find(r=>r.id===p.quotedReply&&!blocked.has(r.author))||p.quotedReplyData)?.text||'');
  const tokenSets=new Map(posts.map(p=>[p.id,new Set(topicWords(textOf(p)))]));
  const frequencies=new Map<string,number>();
  for(const tokens of tokenSets.values())for(const t of tokens)frequencies.set(t,(frequencies.get(t)||0)+1);
  const vectors=new Map(posts.map(p=>{
    const entries=[...tokenSets.get(p.id)!].map(t=>[t,Math.log(1+posts.length/(1+(frequencies.get(t)||0)))] as const);
    const norm=Math.sqrt(entries.reduce((sum,[,v])=>sum+v*v,0))||1;
    return [p.id,new Map(entries.map(([t,v])=>[t,v/norm]))] as const;
  }));
  if(user&&preferences.personalizeInterests)for(const p of posts){
    let weight=user&&data.likes[p.id]?.includes(user)?2:0;
    // Disagreement with a post is not an instruction to hide its entire topic.
    if(user&&data.saves[user]?.includes(p.id))weight+=3;
    if(user&&data.reposts?.some(r=>r.user===user&&r.post===p.id))weight+=3;
    if(user&&data.replies.some(reply=>reply.post===p.id&&reply.author===user))weight+=2.5;
    for(const kind of ['click','read','share'] as const){
      const latest=(data.engagement||[]).filter(e=>e.post===p.id&&e.viewer===viewer&&e.kind===kind&&e.at<=now).reduce((at,e)=>Math.max(at,e.at),0);
      if(latest)weight+=(kind==='share'?2:kind==='read'?1:.75)*decay(latest,now,30);
    }
    weight=Math.min(5,weight);
    for(const [token,value] of vectors.get(p.id)!)interests.set(token,(interests.get(token)||0)+weight*value);
  }
  // Collaborative topic affinity stays inside ranking. It uses the content
  // interests of accounts with overlapping positive activity; no accounts or
  // peer lists are returned to the UI.
  const collaborativeInterests=new Map<string,number>();
  if(user&&preferences.personalizeInterests){
    const candidateIds=new Set(posts.map(post=>post.id)),authorsById=new Map(posts.map(post=>[post.id,post.author])),weightsByAccount=new Map<string,Map<string,number>>();
    const addPositive=(account:string,id:string,weight:number)=>{
      if(!candidateIds.has(id)||weight<=0)return;
      const weights=weightsByAccount.get(account)||new Map<string,number>();
      weights.set(id,Math.min(4,(weights.get(id)||0)+weight));weightsByAccount.set(account,weights);
    };
    for(const [id,accounts] of Object.entries(data.likes))for(const account of accounts)if(account!==authorsById.get(id))addPositive(account,id,.9);
    for(const [account,ids] of Object.entries(data.saves))for(const id of ids)addPositive(account,id,1.35);
    for(const repost of data.reposts||[])addPositive(repost.user,repost.post,1.25);
    for(const reply of data.replies)if(reply.created<=now&&reply.created>=now-90*DAY)addPositive(reply.author,reply.post,.9*decay(reply.created,now,30));
    for(const event of data.engagement||[]){
      if(!event.viewer.startsWith('person:')||event.at>now||event.at<now-90*DAY)continue;
      const age=decay(event.at,now,30),account=event.viewer.slice(7);
      if(event.kind==='click')addPositive(account,event.post,.2*age);
      if(event.kind==='read')addPositive(account,event.post,.8*age);
      if(event.kind==='share')addPositive(account,event.post,1.1*age);
      if(event.kind==='dwell')addPositive(account,event.post,.3*Math.min(1,(event.durationMs||0)/60_000)*age);
    }
    const positivePosts=(account:string)=>weightsByAccount.get(account)||new Map<string,number>();
    const profile=(weights:Map<string,number>)=>{
      const values=new Map<string,number>();
      for(const [id,weight] of weights)for(const [token,value] of vectors.get(id)!)values.set(token,(values.get(token)||0)+weight*value);
      const norm=Math.sqrt([...values.values()].reduce((sum,value)=>sum+value*value,0))||1;
      for(const [token,value] of values)values.set(token,value/norm);
      return values;
    };
    const ownProfile=profile(positivePosts(user));
    if(ownProfile.size){
      const blockedBy=new Set(Object.entries(data.blocks).filter(([,blockedIds])=>blockedIds.includes(user)).map(([account])=>account));
      const followedSources=new Set(data.follows[user]||[]);
      const neighbors=data.people.filter(person=>person.id!==user&&!blocked.has(person.id)&&!blockedBy.has(person.id)&&(!getSettings(data,person.id).privateAccount||followedSources.has(person.id))&&getSettings(data,person.id).personalizeInterests)
        .map(person=>({id:person.id,weights:positivePosts(person.id)})).filter(person=>person.weights.size)
        .map(person=>{const interests=profile(person.weights),similarity=[...ownProfile].reduce((sum,[token,value])=>sum+value*(interests.get(token)||0),0);return {...person,similarity};})
        .filter(person=>person.similarity>=.12).sort((a,b)=>b.similarity-a.similarity).slice(0,40);
      for(const neighbor of neighbors){
        const strength=Math.min(.7,neighbor.similarity)*Math.min(1,neighbor.weights.size/2);
        for(const [id,weight] of neighbor.weights)for(const [token,value] of vectors.get(id)!)collaborativeInterests.set(token,(collaborativeInterests.get(token)||0)+strength*weight*value);
      }
      const norm=Math.sqrt([...collaborativeInterests.values()].reduce((sum,value)=>sum+value*value,0))||1;
      for(const [token,value] of collaborativeInterests)collaborativeInterests.set(token,value/norm);
    }
  }
  const lengthWeights=new Map<string,number>();
  if(user&&preferences.personalizeInterests){
    const candidateIds=new Set(posts.map(post=>post.id));
    const addLengthSignal=(id:string,weight:number)=>{
      if(!candidateIds.has(id))return;
      lengthWeights.set(id,Math.min(5,(lengthWeights.get(id)||0)+weight));
    };
    for(const post of posts){
      if(data.likes[post.id]?.includes(user))addLengthSignal(post.id,1.5);
      if(data.saves[user]?.includes(post.id))addLengthSignal(post.id,2);
      for(const repost of data.reposts||[])if(repost.user===user&&repost.post===post.id)addLengthSignal(post.id,2);
    }
    for(const reply of data.replies)if(reply.author===user&&reply.created<=now)addLengthSignal(reply.post,1.5*decay(reply.created,now,30));
    const actions=new Map<string,{click:number;read:number;share:number}>();
    for(const event of data.engagement||[]){
      if(event.viewer!==viewer||event.at>now||event.at<now-90*DAY)continue;
      const action=actions.get(event.post)||{click:0,read:0,share:0};
      if(event.kind==='click')action.click=Math.max(action.click,.8*decay(event.at,now,30));
      if(event.kind==='read')action.read=Math.max(action.read,1.4*decay(event.at,now,30));
      if(event.kind==='share')action.share=Math.max(action.share,1.5*decay(event.at,now,30));
      actions.set(event.post,action);
    }
    for(const [id,action] of actions)addLengthSignal(id,Math.max(action.click,action.read,action.share));
  }
  const lengthTotals=new Map<string,number>(),mediaTotals=new Map<string,number>(),comboTotals=new Map<string,number>(),postsById=new Map(posts.map(post=>[post.id,post]));
  for(const [id,weight] of lengthWeights){
    const post=postsById.get(id)!;
    const length=lengthGroup(post),media=mediaGroup(post),combo=`${length}:${media}`;
    lengthTotals.set(length,(lengthTotals.get(length)||0)+weight);
    mediaTotals.set(media,(mediaTotals.get(media)||0)+weight);
    comboTotals.set(combo,(comboTotals.get(combo)||0)+weight);
  }
  const totalLengthWeight=[...lengthTotals.values()].reduce((sum,weight)=>sum+weight,0);
  const interestNorm=Math.sqrt([...interests.values()].reduce((sum,v)=>sum+v*v,0))||1;
  const candidates=posts.map(post=>{
    const directAffinity=preferences.personalizeInterests?Math.min(1,[...vectors.get(post.id)!].reduce((sum,[t,v])=>sum+v*(interests.get(t)||0),0)/interestNorm):0;
    const sharedAffinity=preferences.personalizeInterests?Math.min(1,[...vectors.get(post.id)!].reduce((sum,[t,v])=>sum+v*(collaborativeInterests.get(t)||0),0)):0;
    const affinity=collaborativeInterests.size?directAffinity*.7+sharedAffinity*.3:directAffinity;
    const connected=user&&followed.has(post.author)&&data.follows[post.author]?.includes(user);
    const friendEndorsement=post.serverFollowedEndorsed||[...followed].some(friend=>friend!==post.author&&(data.likes[post.id]?.includes(friend)||data.reposts?.some(r=>r.user===friend&&r.post===post.id)));
    const s=postSignals(data,post,'feed',now);
    const quality=.15*s.votes+.15*s.commitment+.1*s.discussion+.1*s.interaction;
    const seen=(data.engagement||[]).filter(e=>e.post===post.id&&e.viewer===viewer&&e.context==='feed'&&e.kind==='impression'&&e.at<=now&&e.at>=now-7*DAY);
    const fatigue=.1*bounded(new Set(seen.map(e=>Math.floor(e.at/DAY))).size,2);
    const lengthPreference=totalLengthWeight ? 0.12*(lengthTotals.get(lengthGroup(post))||0)/totalLengthWeight : 0;
    const mediaWeight=mediaTotals.get(mediaGroup(post))||0,comboWeight=comboTotals.get(`${lengthGroup(post)}:${mediaGroup(post)}`)||0;
    const mediaPreference=totalLengthWeight?0.1*mediaWeight/totalLengthWeight:0;
    const comboPreference=totalLengthWeight?0.1*comboWeight/totalLengthWeight:0;
    const platformScore=.3*s.freshness+quality;
    const personalScore=.35*affinity+(followed.has(post.author)?.25:0)+(connected?.05:0)+(friendEndorsement?.1:0)+lengthPreference+mediaPreference+comboPreference-fatigue-(user&&data.dislikes?.[post.id]?.includes(user)?.7:0);
    return {post,score:platformScore+personalScore,discovery:!followed.has(post.author)&&affinity<=.05&&!(user&&data.dislikes?.[post.id]?.includes(user))};
  }).sort((a,b)=>b.score-a.score||b.post.created-a.post.created||a.post.id.localeCompare(b.post.id));
  const result:Post[]=[];
  while(candidates.length){
    // Every fifth slot leaves room for fresh discovery. Avoid three consecutive
    // posts from one author when an alternative is available.
    const previous=result.at(-1)?.author,repeat=result.length>=2&&previous===result.at(-2)?.author;
    const allowed=(p:Post)=>!repeat||p.author!==previous;
    const bestAllowed=candidates.find(c=>allowed(c.post))||candidates[0];
    const similar=(a:Post,b:Post)=>{
      if((a.quotedPost||a.quotedReply||a.id)===(b.quotedPost||b.quotedReply||b.id))return 1;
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
