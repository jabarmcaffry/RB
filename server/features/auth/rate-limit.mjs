import {createHash} from 'node:crypto';
import {database} from '../../infrastructure/database.mjs';
const tokenHash=value=>createHash('sha256').update(value).digest();

export function rateLimitScope(request){const route=new URL(request.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi,':id');return `${request.method}:${route}`;}
export async function rateLimit(request,key,limit=8,{accountWide=false,windowSeconds=900}={}){
  const client=accountWide?'account':(request.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim();
  // Keep the existing authentication buckets; short activity windows are separate.
  const scope=rateLimitScope(request)+(windowSeconds===900?'':`|window:${windowSeconds}`);
  const digest=tokenHash(`${client}|${key}|${scope}`);
  const rows=await database()`insert into auth_rate_limits(key_hash,window_started_at,attempts) values (${digest},now(),1) on conflict(key_hash) do update set attempts=case when auth_rate_limits.window_started_at<now()-make_interval(secs=>${windowSeconds}) then 1 else auth_rate_limits.attempts+1 end,window_started_at=case when auth_rate_limits.window_started_at<now()-make_interval(secs=>${windowSeconds}) then now() else auth_rate_limits.window_started_at end,updated_at=now() returning attempts,window_started_at`;
  if(Number(rows[0]?.attempts)>limit){
    const retryAfter=Math.max(1,Math.ceil((new Date(rows[0].window_started_at).getTime()+windowSeconds*1000-Date.now())/1000));
    throw Object.assign(new Error('Too many attempts. Try again shortly.'),{status:429,code:'rate_limited',retryAfter});
  }
}
