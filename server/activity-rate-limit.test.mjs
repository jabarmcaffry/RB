import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {neonConfig} from '@neondatabase/serverless';
import {rateLimit,rateLimitScope} from './public-auth.mjs';

test('activity limits allow normal navigation, expire quickly, and do not weaken authentication limits',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  await db.exec('create table auth_rate_limits(key_hash bytea primary key,window_started_at timestamptz not null,attempts integer not null,updated_at timestamptz default now())');
  const previousUrl=process.env.DATABASE_URL,previousFetch=neonConfig.fetchFunction;
  process.env.DATABASE_URL='postgres://test:test@rate.test/rebur';
  t.after(()=>{neonConfig.fetchFunction=previousFetch;if(previousUrl===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previousUrl;});
  neonConfig.fetchFunction=async(_url,{body})=>{
    const {query,params}=JSON.parse(body),{rows,fields}=await db.query(query,params,{rowMode:'array',serializers:{16:String,17:String},parsers:{17:String,1184:String}});
    return Response.json({fields,rows:rows.map(row=>row.map(value=>value===null?null:String(value)))});
  };
  const activity=new Request('https://rebur.test/api/account/state',{method:'PUT'});
  // An exhausted old 15-minute bucket must not keep blocking routine saves.
  const oldKey=createHash('sha256').update(`unknown|viewer|${rateLimitScope(activity)}`).digest();
  await db.query('insert into auth_rate_limits(key_hash,window_started_at,attempts) values ($1,now(),1000)',[oldKey]);
  for(let i=0;i<120;i++)await rateLimit(activity,'viewer',120,{windowSeconds:60});
  await assert.rejects(rateLimit(activity,'viewer',120,{windowSeconds:60}),error=>error.status===429&&error.retryAfter>0&&error.retryAfter<=60);
  await db.exec("update auth_rate_limits set window_started_at=now()-interval '61 seconds' where attempts=121");
  await rateLimit(activity,'viewer',120,{windowSeconds:60});
  const login=new Request('https://rebur.test/api/auth/login',{method:'POST'});
  for(let i=0;i<10;i++)await rateLimit(login,'user@example.test',10);
  await assert.rejects(rateLimit(login,'user@example.test',10),error=>error.status===429&&error.retryAfter>60);
  await rateLimit(activity,'viewer',120,{windowSeconds:60});
  await assert.rejects(rateLimit(login,'user@example.test',10),error=>error.status===429);
});
