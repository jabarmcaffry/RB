import { database } from './db.mjs';
import { publicSession, rateLimit } from './public-auth.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const bad=(message,status=400)=>Object.assign(new Error(message),{status,code:'invalid_input'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const settingsKeys=new Set(['theme','readingSize','reducedMotion','personalizeInterests','notifyReplies','notifyFollowedPosts','notifyLikes','notifyMentions','notifyReposts','notifyFollows','dataSaver','autoplayVideos','mutedWords']);
const settingsValid=(value)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([key,item])=>settingsKeys.has(key)&&(
  key==='theme'?['system','light','dark'].includes(item):key==='readingSize'?['normal','large'].includes(item):key==='mutedWords'?typeof item==='string'&&item.length<=4000:typeof item==='boolean'));
function normalize(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['settings','homepage','saves','dislikes','engagement','notices','reposts'].includes(key)))throw bad('Invalid account state.');
  const ids=(field,max)=>{const list=value[field]??[];if(!Array.isArray(list)||list.length>max||!list.every(item=>typeof item==='string'&&uuid.test(item)))throw bad(`Invalid ${field}.`);return [...new Set(list)];};
  if(!settingsValid(value.settings||{}))throw bad('Invalid settings.');
  if(value.homepage!==undefined&&!['home','for-you'].includes(value.homepage))throw bad('Invalid homepage.');
  const engagement=value.engagement??[];
  if(!Array.isArray(engagement)||engagement.length>5000||!engagement.every(item=>item&&uuid.test(item.post)&&typeof item.viewer==='string'&&item.viewer.length<=80&&typeof item.context==='string'&&item.context.length<=500&&['impression','click','read','share'].includes(item.kind)&&Number.isFinite(item.at)&&item.at>0&&(item.position===undefined||(Number.isSafeInteger(item.position)&&item.position>=0))))throw bad('Invalid feed activity.');
  const notices=value.notices??[];
  if(!Array.isArray(notices)||notices.length>1000||!notices.every(item=>item&&uuid.test(item.id)&&uuid.test(item.actor)&&uuid.test(item.post)&&typeof item.text==='string'&&item.text.length<=500&&typeof item.read==='boolean'&&Number.isFinite(item.created)&&['reply','post','like','mention','repost','follow','followRequest'].includes(item.kind)))throw bad('Invalid notifications.');
  const reposts=value.reposts??[];
  if(!Array.isArray(reposts)||reposts.length>5000||!reposts.every(item=>item&&uuid.test(item.post)&&uuid.test(item.id)&&Number.isFinite(item.created)&&(item.comment===undefined||typeof item.comment==='string'&&item.comment.length<=500)))throw bad('Invalid reposts.');
  return {settings:value.settings||{},homepage:value.homepage||'home',saves:ids('saves',10000),dislikes:ids('dislikes',10000),engagement,notices,reposts};
}
export async function handlePublicState(request){
  const viewer=await publicSession(request);await rateLimit(request,viewer.id,60);
  if(request.method==='GET'){
    const rows=await database()`select state from public_account_state where account_id=${viewer.id}`;
    return json({state:rows[0]?.state||{}});
  }
  if(request.method!=='PUT')return json({error:'Not found'},404);
  let input;try{input=await request.json();}catch{throw bad('Expected a JSON object.');}
  const state=normalize(input);
  const rows=await database()`insert into public_account_state(account_id,state,updated_at) values (${viewer.id},${JSON.stringify(state)}::jsonb,now()) on conflict(account_id) do update set state=excluded.state,updated_at=now() returning updated_at`;
  return json({saved:true,updatedAt:rows[0].updated_at});
}
