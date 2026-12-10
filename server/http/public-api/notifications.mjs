import { database } from '../../infrastructure/database.mjs';
import {publicSession} from './auth.mjs';
import {rateLimit} from '../../features/auth/rate-limit.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const invalid=(message)=>Object.assign(new Error(message),{status:400,code:'invalid_input'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function handlePublicNotifications(request,url){
  const account=await publicSession(request);await rateLimit(request,account.id,120,{windowSeconds:60});
  if(url.pathname==='/api/notifications'&&request.method==='GET'){
    const limit=Math.min(100,Math.max(1,Number(url.searchParams.get('limit')||50)));
    const rows=await database()`select n.id,n.actor_id,n.target_kind,n.target_id,n.kind,n.body,n.read_at,n.created_at,a.username,a.display_name,(select avatar_id from public_profile_photos where account_id=a.id) avatar_id from public_notifications n join user_accounts a on a.id=n.actor_id where n.recipient_id=${account.id} order by n.created_at desc,n.id desc limit ${limit}`;
    return json({notices:rows.map(row=>({id:row.id,user:account.id,actor:row.actor_id,post:row.target_kind==='profile'?`profile:${row.target_id}`:row.target_id,text:row.body,kind:row.kind,read:!!row.read_at,created:new Date(row.created_at).getTime(),person:{id:row.actor_id,username:row.username,name:row.display_name,avatarId:row.avatar_id}}))});
  }
  if(url.pathname==='/api/notifications/read'&&request.method==='POST'){
    let input;try{input=await request.json();}catch{throw invalid('Expected a JSON request.');}
    if(input?.all===true){const rows=await database()`update public_notifications set read_at=now() where recipient_id=${account.id} and read_at is null returning id`;return json({updated:rows.length});}
    const ids=input?.ids;if(!Array.isArray(ids)||ids.length>100||!ids.every(id=>typeof id==='string'&&uuid.test(id)))throw invalid('Choose valid notification IDs.');
    if(!ids.length)return json({updated:0});
    const rows=await database()`update public_notifications set read_at=now() where recipient_id=${account.id} and id=any(${ids}::uuid[]) and read_at is null returning id`;
    return json({updated:rows.length});
  }
  return json({error:'Not found'},404);
}
