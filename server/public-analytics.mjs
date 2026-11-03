import { database } from './db.mjs';
import { publicSession, rateLimit } from './public-auth.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function getPublicPostAnalytics(request,id){
  const account=await publicSession(request);await rateLimit(request,account.id,60);
  if(!uuid.test(id))return json({error:'Post not found.'},404);
  const sql=database();
  const owned=await sql`select id from public_posts where id=${id} and account_id=${account.id} limit 1`;
  if(!owned.length)return json({error:'Post not found.'},404);
  const daysValue=new URL(request.url).searchParams.get('days'),days=daysValue==='7'?7:daysValue==='30'?30:null;
  const rows=await sql`select account_id,kind,context,event_day::text event_day,duration_ms from public_post_engagement where post_id=${id} and (${days}::int is null or event_day>=current_date-${Math.max(0,(days||1)-1)}::int) order by event_day,created_at`;
  const clicks=new Map(),impressions=new Map(),reads=new Map(),shares=new Map();
  const eventKey=row=>`${row.account_id}|${row.context}|${row.event_day}`;
  for(const row of rows){const key=eventKey(row),event={viewer:row.account_id,context:row.context,date:row.event_day};if(row.kind==='click')clicks.set(key,event);if(row.kind==='impression')impressions.set(key,event);if(row.kind==='read')reads.set(key,event);if(row.kind==='share')shares.set(key,event);}
  const dwellByViewerDay=new Map();
  for(const row of rows.filter(event=>event.kind==='dwell')){const key=`${row.account_id}|${row.event_day}`;dwellByViewerDay.set(key,Math.max(dwellByViewerDay.get(key)||0,row.duration_ms||0));}
  const dwellSamples=[...dwellByViewerDay.values()].filter(duration=>duration>=1000);
  const listing=context=>context==='feed'||context==='following'||context.startsWith('search:')||context.startsWith('boost:');
  const listedImpressions=[...impressions.values()].filter(event=>listing(event.context));
  const listedClicks=[...clicks.values()].filter(event=>listing(event.context));
  const sourceDefinitions=[['Search',context=>context.startsWith('search:')],['For You',context=>context==='feed'],['Following',context=>context==='following'],['Direct',context=>context==='direct'],['Boost preview',context=>context.startsWith('boost:')]];
  const sources=sourceDefinitions.map(([label,matches])=>{const shown=listedImpressions.filter(event=>matches(event.context)),opened=listedClicks.filter(event=>matches(event.context)),read=rows.filter(event=>event.kind==='read'&&matches(event.context));return {label,impressions:shown.length,opens:opened.length,uniqueReaders:new Set(opened.map(event=>event.viewer)).size,reads:read.length,rate:shown.length?opened.length/shown.length:null};});
  const queryMap=new Map();
  for(const event of listedImpressions){const query=event.context.startsWith('search:')?event.context.slice(7):event.context.includes(':search:')?event.context.slice(event.context.indexOf(':search:')+8):null;if(query){const item=queryMap.get(query)||{query,impressions:0,clicks:0};item.impressions++;queryMap.set(query,item);}}
  for(const event of listedClicks){const query=event.context.startsWith('search:')?event.context.slice(7):event.context.includes(':search:')?event.context.slice(event.context.indexOf(':search:')+8):null;if(query&&queryMap.has(query))queryMap.get(query).clicks++;}
  const today=new Date(),recent=Array.from({length:7},(_,index)=>{const date=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-(6-index))).toISOString().slice(0,10);const visitors=new Set([...clicks.values()].filter(event=>listing(event.context)&&event.date===date).map(event=>event.viewer));return {date,opens:visitors.size};});
  const [counts,replyCounts,lifetimeViews,reposts]=await Promise.all([
    sql`select (select count(*)::int from public_post_likes where post_id=${id}) likes,(select count(*)::int from public_account_state where state->'dislikes' @> jsonb_build_array(${id}::text)) dislikes,(select count(*)::int from public_account_state where state->'saves' @> jsonb_build_array(${id}::text)) saves`,
    sql`select count(*)::int replies,count(distinct account_id)::int participants from public_replies where post_id=${id} and publication_state='published'`
    ,sql`select count(*)::int count from public_post_engagement where post_id=${id} and kind='click'`,
    sql`select count(*)::int count from public_posts where quoted_post_id=${id} and publication_state='published'`
  ]);
  const impressionsCount=listedImpressions.length,clickCount=listedClicks.length;
  return json({stats:{views:lifetimeViews[0]?.count||0,impressions:impressionsCount,opens:clicks.size,uniqueReaders:new Set([...clicks.values()].map(event=>event.viewer)).size,resultClicks:clickCount,rate:impressionsCount?clickCount/impressionsCount:null,reads:reads.size,avgDwellMs:dwellSamples.length?Math.round(dwellSamples.reduce((sum,duration)=>sum+duration,0)/dwellSamples.length):null,dwellSamples:dwellSamples.length,likes:counts[0]?.likes||0,dislikes:counts[0]?.dislikes||0,saves:counts[0]?.saves||0,reposts:reposts[0]?.count||0,replies:replyCounts[0]?.replies||0,participants:replyCounts[0]?.participants||0,shares:new Set([...shares.values()].map(event=>event.viewer)).size,sources,queries:[...queryMap.values()].sort((a,b)=>b.clicks-a.clicks||b.impressions-a.impressions).slice(0,10),recent}});
}
