import test from 'node:test';
import assert from 'node:assert/strict';
import {readPublicMedia,readPublicMediaHls} from './media-read.mjs';

const id='123e4567-e89b-42d3-a456-426614174000';
const master=`approved/${id}/stream/master.m3u8`;
function sqlMock(responses,queries=[]){
  let call=0;
  return async(strings,...values)=>{queries.push({text:Array.from(strings).join(' '),values});return responses[call++]||[];};
}
function objectRead(calls){
  return async(key,options={})=>{
    calls.push({key,options});
    const bytes=options.range?'bytes 0-2/6':undefined;
    return {ContentLength:3,...(bytes?{ContentRange:bytes}:{}),Body:{transformToWebStream:()=>new Response('abc').body}};
  };
}

test('public media links redirect HLS videos to a protected master-playlist route',async()=>{
  const response=await readPublicMedia(new Request(`https://app.test/api/media/${id}`),id,{
    session:async()=>null,
    sql:sqlMock([[{approved_key:master,audience:'everyone'}]]),
  });
  assert.equal(response.status,302);
  assert.equal(response.headers.get('location'),`https://app.test/api/media/${id}/hls/master.m3u8`);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
});

test('visible HLS playlist and range-requested segment stream through approved-object reads',async()=>{
  const calls=[],queries=[];
  const response=await readPublicMediaHls(new Request(`https://app.test/api/media/${id}/hls/720p/stream.ts`,{headers:{range:'bytes=0-2'}}),id,'720p/stream.ts',{
    session:async()=>null,
    sql:sqlMock([[{approved_key:master}]],queries),
    read:objectRead(calls),
  });
  assert.equal(response.status,206);
  assert.equal(response.headers.get('content-type'),'video/mp2t');
  assert.equal(response.headers.get('content-range'),'bytes 0-2/6');
  assert.equal(await response.text(),'abc');
  assert.equal(calls[0].key,`approved/${id}/stream/720p/stream.ts`);
  assert.equal(calls[0].options.range,'bytes=0-2');
  assert.match(queries[0].text,/profile\.private_account/);
  assert.match(queries[0].text,/p\.audience<>'private'/);
  assert.match(queries[0].text,/mutual\.requester_id/);
  assert.match(queries[0].text,/public_blocks/);
  assert.match(queries[0].text,/c\.restricted/);
});

test('moderator can read a held HLS preview, but unauthorized callers cannot',async()=>{
  const calls=[],queries=[];
  const response=await readPublicMediaHls(new Request(`https://admin.test/api/media/${id}/hls/master.m3u8`),id,'master.m3u8',{
    session:async()=>null,
    sql:sqlMock([[],[{stream_key:master}]],queries),
    adminSession:async(_request,roles)=>{assert.ok(roles.includes('moderator'));return {subject:'moderator'};},
    read:objectRead(calls),
  });
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'application/vnd.apple.mpegurl');
  assert.equal(calls[0].key,master);
  assert.match(queries[1].text,/status in \('pending','reviewing','escalated'\)/);
  assert.match(queries[1].text,/c\.restricted/);

  const denied=await readPublicMediaHls(new Request(`https://admin.test/api/media/${id}/hls/master.m3u8`),id,'master.m3u8',{
    session:async()=>null,
    sql:sqlMock([[],[]]),
    adminSession:async()=>{throw new Error('forbidden');},
    read:async()=>{throw new Error('storage must not be read');},
  });
  assert.equal(denied.status,404);
});

test('HLS paths and byte ranges are strictly validated before object reads',async()=>{
  let reads=0;
  const dependencies={sql:sqlMock([[{approved_key:master}]]),read:async()=>{reads++;return {Body:{transformToWebStream:()=>new Response('x').body}};}};
  const traversal=await readPublicMediaHls(new Request('https://app.test/x'),id,'../secret',dependencies);
  assert.equal(traversal.status,404);
  const badRange=await readPublicMediaHls(new Request('https://app.test/x',{headers:{range:'bytes=bogus'}}),id,'480p/stream.ts',dependencies);
  assert.equal(badRange.status,416);
  assert.equal(reads,0);
});

import {PGlite} from '@electric-sql/pglite';
import {randomUUID} from 'node:crypto';

test('HLS visibility SQL enforces public, private, mutual-follow, block, and restricted-case rules',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  await db.exec(`
    create table media_assets(id uuid primary key,approved_key text,state text,content_type text);
    create table public_post_media(media_id uuid,post_id uuid);
    create table public_posts(id uuid primary key,account_id uuid,audience text,publication_state text);
    create table user_accounts(id uuid primary key,status text,beta_access text,email_verified_at timestamptz);
    create table public_profiles(account_id uuid,private_account boolean);
    create table moderation_cases(media_id uuid,restricted boolean,status text);
    create table public_follows(requester_id uuid,recipient_id uuid);
    create table public_blocks(blocker_id uuid,blocked_id uuid);
  `);
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  const owner=randomUUID(),viewer=randomUUID();
  await sql`insert into user_accounts values(${owner},'active','approved',now()),(${viewer},'active','approved',now())`;
  await sql`insert into public_profiles values(${owner},false),(${viewer},false)`;
  const addMedia=async(audience,{restricted=false,privateProfile=false,blocked=false}={})=>{
    const postId=randomUUID(),mediaId=randomUUID();
    await sql`insert into public_posts values(${postId},${owner},${audience},'published')`;
    await sql`insert into media_assets values(${mediaId},${'approved/'+mediaId+'/stream/master.m3u8'},'published','video/mp4')`;
    await sql`insert into public_post_media values(${mediaId},${postId})`;
    if(restricted)await sql`insert into moderation_cases values(${mediaId},true,'pending')`;
    if(privateProfile)await sql`update public_profiles set private_account=true where account_id=${owner}`;
    if(blocked)await sql`insert into public_blocks values(${viewer},${owner})`;
    return mediaId;
  };
  const read=async(mediaId,viewerId=null)=>readPublicMediaHls(new Request('https://app.test/'),mediaId,'master.m3u8',{
    sql,session:async()=>viewerId?{id:viewerId}:null,adminSession:async()=>{throw new Error('not a moderator');},
    read:async()=>({ContentLength:3,Body:{transformToWebStream:()=>new Response('HLS').body}}),
  });
  const publicVideo=await addMedia('everyone');
  assert.equal((await read(publicVideo)).status,200);
  const regular=await readPublicMedia(new Request(`https://app.test/api/media/${publicVideo}`),publicVideo,{sql,session:async()=>null});
  assert.equal(regular.status,302);
  assert.equal(regular.headers.get('location'),`https://app.test/api/media/${publicVideo}/hls/master.m3u8`);
  const followersVideo=await addMedia('followers');
  assert.equal((await read(followersVideo)).status,404);
  await sql`insert into public_follows values(${viewer},${owner})`;
  assert.equal((await read(followersVideo,viewer)).status,404,'followers-only access requires a mutual follow');
  await sql`insert into public_follows values(${owner},${viewer})`;
  assert.equal((await read(followersVideo,viewer)).status,200);
  const privateVideo=await addMedia('private');
  assert.equal((await read(privateVideo,viewer)).status,404,'private-audience posts remain author-only');
  const blockedVideo=await addMedia('everyone',{blocked:true});
  assert.equal((await read(blockedVideo,viewer)).status,404,'either-side blocks deny access');
  await sql`delete from public_blocks`;
  const restrictedVideo=await addMedia('everyone',{restricted:true});
  assert.equal((await read(restrictedVideo)).status,404,'unresolved restricted cases remain hidden');
  const privateProfileVideo=await addMedia('everyone',{privateProfile:true});
  assert.equal((await read(privateProfileVideo)).status,404,'private accounts are not public even for everyone-audience posts');
  assert.equal((await read(privateProfileVideo,viewer)).status,200,'an approved follower may access an everyone-audience post on a private account');
});
