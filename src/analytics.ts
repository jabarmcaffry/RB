import type {Data,Post} from './model';
export function postAnalytics(data:Data,post:Post,days:number|null=30,now=Date.now(),boostId?:string){
 const start=days===null?0:now-days*86400000;
 const events=(data.engagement||[]).filter(e=>e.post===post.id&&e.viewer!==`person:${post.author}`&&e.at>=start&&e.at<=now&&(!boostId||e.context===`boost:${boostId}:feed`||e.context===`boost:${boostId}:search`||e.context.startsWith(`boost:${boostId}:search:`)));
 const key=(e:typeof events[number])=>JSON.stringify([e.viewer,e.context,Math.floor(e.at/86400000)]);
 const exposures=new Map(events.filter(e=>e.kind==='impression').map(e=>[key(e),e]));
 const clicks=new Map(events.filter(e=>e.kind==='click'&&exposures.has(key(e))).map(e=>[key(e),e]));
 const reads=new Map(events.filter(e=>e.kind==='read'&&clicks.has(key(e))).map(e=>[key(e),e]));
 const dwellByViewerDay=new Map<string,number>();
 for(const event of events.filter(e=>e.kind==='dwell'&&Number.isFinite(e.durationMs))){const visit=JSON.stringify([event.viewer,Math.floor(event.at/86400000)]);dwellByViewerDay.set(visit,Math.max(dwellByViewerDay.get(visit)||0,event.durationMs||0));}
 const dwellSamples=[...dwellByViewerDay.values()].filter(duration=>duration>=1000);
 const listing=(context:string)=>context==='feed'||context==='following'||context.startsWith('search:')||context.startsWith('boost:');
 const impressions=[...exposures.values()].filter(e=>listing(e.context));
 const resultClicks=[...clicks.values()].filter(e=>listing(e.context));
 const rate=impressions.length?resultClicks.length/impressions.length:null;
 const sources=['Search','For You','Following','Direct','Boost preview'].map(label=>{
  const matches=(context:string)=>label==='Search'?context.startsWith('search:'):label==='For You'?context==='feed':label==='Following'?context==='following':label==='Direct'?context==='direct':context.startsWith('boost:');
  const sourceImpressions=impressions.filter(e=>matches(e.context)),sourceClicks=[...clicks.values()].filter(e=>matches(e.context)),sourceReads=[...reads.values()].filter(e=>matches(e.context));
  return {label,impressions:sourceImpressions.length,opens:sourceClicks.length,uniqueReaders:new Set(sourceClicks.map(e=>e.viewer)).size,reads:sourceReads.length,rate:sourceImpressions.length?sourceClicks.length/sourceImpressions.length:null};
 });
 const queryOf=(context:string)=>context.startsWith('search:')?context.slice(7):context.startsWith('boost:')&&context.includes(':search:')?context.slice(context.indexOf(':search:')+8):null;
 const queryMap=new Map<string,{query:string;impressions:number;clicks:number}>();
 for(const e of impressions.filter(e=>queryOf(e.context)!==null)){const query=queryOf(e.context)!,row=queryMap.get(query)||{query,impressions:0,clicks:0};row.impressions++;queryMap.set(query,row);}
 for(const e of resultClicks.filter(e=>queryOf(e.context)!==null)){const row=queryMap.get(queryOf(e.context)!);if(row)row.clicks++;}
 const recent=Array.from({length:7},(_,i)=>{const date=new Date(now-(6-i)*86400000).toISOString().slice(0,10);const visitors=new Set(resultClicks.filter(e=>new Date(e.at).toISOString().slice(0,10)===date).map(e=>e.viewer));return {date,opens:visitors.size};});
 const replies=data.replies.filter(r=>r.post===post.id);
 return {views:post.views||0,impressions:impressions.length,opens:clicks.size,uniqueReaders:new Set([...clicks.values()].map(e=>e.viewer)).size,resultClicks:resultClicks.length,rate,reads:reads.size,avgDwellMs:dwellSamples.length?Math.round(dwellSamples.reduce((sum,duration)=>sum+duration,0)/dwellSamples.length):null,dwellSamples:dwellSamples.length,likes:new Set(data.likes[post.id]||[]).size,dislikes:new Set(data.dislikes?.[post.id]||[]).size,saves:Object.values(data.saves).filter(ids=>ids.includes(post.id)).length,shares:new Set(events.filter(e=>e.kind==='share').map(e=>e.viewer)).size,reposts:new Set((data.reposts||[]).filter(r=>r.post===post.id).map(r=>r.user)).size,replies:replies.length,participants:new Set(replies.map(r=>r.author)).size,sources,queries:[...queryMap.values()].sort((a,b)=>b.clicks-a.clicks||b.impressions-a.impressions).slice(0,10),recent};
}
