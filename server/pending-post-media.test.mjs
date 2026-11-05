import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {neonConfig} from '@neondatabase/serverless';
import {handleAdminApi} from './admin-api.mjs';
import {stagePostMedia,finishProcessedPostMedia} from './pending-post-media.mjs';
import {readPublicMedia,readPublicMediaThumbnail} from './public-media-read.mjs';
import {createPublicPost,listPublicPosts} from './public-posts.mjs';

test('processed media is visible while queued and moderators can approve, hold, or remove it',async t=>{
  const db=await PGlite.create();
  t.after(()=>db.close());
  const migrations=new URL('./migrations/',import.meta.url);
  for(const name of (await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort()){
    await db.exec(await readFile(new URL(name,migrations),'utf8'));
  }
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  const adminOrigin='https://admin.rebur.test',token='test-moderator-session';
  const env={ADMIN_ORIGIN:adminOrigin,DATABASE_URL:'postgres://test:test@rebur.test/rebur',POST_MEDIA_BEFORE_REVIEW:'true'};
  const priorEnv=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  Object.assign(process.env,env);
  const priorFetch=neonConfig.fetchFunction;
  t.after(()=>{
    neonConfig.fetchFunction=priorFetch;
    for(const [key,value] of Object.entries(priorEnv)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
  });
  neonConfig.fetchFunction=async(_url,{body})=>{
    const {query,params}=JSON.parse(body);
    const {fields,rows}=await db.query(query,params,{
      rowMode:'array',serializers:{16:String,17:String,114:String,3802:String},
      parsers:{1009:String,1184:String,114:String,3802:String},
    });
    return Response.json({fields,rows:rows.map(row=>row.map(value=>value===null?null:String(value)))});
  };
  await sql`insert into admin_principals(subject,email) values ('reviewer','reviewer@rebur.test')`;
  await sql`insert into admin_role_grants(subject,role,granted_by) values ('reviewer','admin','test')`;
  await sql`insert into admin_sessions(token_hash,subject,expires_at) values (${createHash('sha256').update(token).digest()},'reviewer',now()+interval '1 hour')`;
  const author=randomUUID();
  await sql`insert into user_accounts(id,username,email,email_verified_at) values (${author},'author','author@rebur.test',now())`;

  const objects=new Map(),moderationCalls=[];
  const approved={provider:'openai',model:'test',flagged:false,scores:{},categories:{}};
  const remove=async key=>objects.delete(key);
  const sign=async key=>{
    assert.ok(objects.has(key),'only the staged copy can be served');
    return `https://media.rebur.test/${key}`;
  };
  const complete=async(contentType,{purpose='post',result=approved,preRestricted=false}={})=>{
    const id=randomUUID(),caseId=randomUUID(),jobId=randomUUID(),video=contentType.startsWith('video/');
    const media={id,content_type:contentType,purpose};
    await sql`insert into media_assets(id,account_id,quarantine_key,content_type,state,purpose) values (${id},${author},${id},${contentType},'processing',${purpose})`;
    await sql`insert into moderation_cases(id,target_kind,target_id,media_id,account_id,source,reason_code)
      values (${caseId},${video?'video':'image'},${id},${id},${author},'upload','awaiting_safety_checks')`;
    if(preRestricted)await sql`insert into moderation_cases(target_kind,target_id,media_id,account_id,source,reason_code,restricted)
      values ('image',${id},${id},${author},'restricted_test','safety_signal',true)`;
    for(const provider of ['upload_processor','google_content_safety','openai']){
      await sql`insert into detector_runs(case_id,provider,state,result_code) values (${caseId},${provider},'pending','awaiting_precheck')`;
    }
    await sql`insert into job_outbox(id,job_type,aggregate_id,idempotency_key,state,attempts) values (${jobId},'process_upload',${id},${jobId},'running',1)`;
    const stage=await stagePostMedia(sql,media,Buffer.from('test media bytes'),video?Buffer.from('test poster bytes'):null,{
      store:async(key,bytes,contentType)=>objects.set(key,{bytes,contentType}),
      remove,sign,moderate:async input=>{
        moderationCalls.push(input);
        if(result instanceof Error)throw result;
        return result;
      },
    });
    await finishProcessedPostMedia(sql,{id:jobId,attempts:1},media,{
      derivativeKey:video?`quarantine/processed/${id}.mp4`:null,posterKey:video?`quarantine/posters/${id}.jpg`:null,
      fastStart:video?new Date().toISOString():null,stage,
    });
    return {id,caseId,key:stage?.key,posterKey:stage?.posterKey,kind:video?'video':'image'};
  };
  const mediaRequest=new Request('https://rebur.test/api/media');
  const read=media=>readPublicMedia(mediaRequest,media.id,{sql,session:async()=>null,sign});
  const thumbnail=media=>readPublicMediaThumbnail(mediaRequest,media.id,{sql,session:async()=>null,sign});
  const create=async(media,text='')=>createPublicPost(new Request('https://rebur.test/api/posts',{
    method:'POST',body:JSON.stringify({text,attachments:media.map(({id,kind},position)=>({id,kind,position,name:`Attachment ${position+1}`}))}),
  }),{sql,session:async()=>({id:author,display_name:'Author'}),rateLimit:async()=>{},notify:async()=>{},moderate:async()=>approved});
  const admin=async(path,body)=>{
    const url=new URL('/api/admin/'+path,adminOrigin);
    return handleAdminApi(new Request(url,{
      headers:{cookie:`rebur_admin_session=${token}`,origin:adminOrigin},
      ...(body?{method:'POST',body:JSON.stringify(body)}:{}),
    }),url,{removeMediaCopies:async(...keys)=>{for(const key of keys)await remove(key);}});
  };
  const photo=await complete('image/png'),video=await complete('video/webm');
  assert.equal((await read(photo)).status,404,'an unattached serving copy stays private');
  assert.equal(moderationCalls.length,1);
  assert.equal(objects.get(video.key).contentType,'video/mp4');
  const response=await create([photo,video],'A post with ordered media');
  assert.equal(response.status,201);
  const post=(await response.json()).post;
  const publicResult=await listPublicPosts(new Request(`https://rebur.test/api/posts?post=${post.id}`),{sql,session:async()=>null});
  assert.equal((await publicResult.json()).posts[0].attachments.length,2);
  assert.equal((await read(photo)).status,302);
  assert.equal((await thumbnail(video)).status,302);
  const queue=(await (await admin('cases')).json()).cases.filter(item=>item.post_id===post.id);
  assert.equal(queue.length,2);
  assert.ok(queue.every(item=>item.status==='pending'&&item.post_publication_state==='published'));

  assert.equal((await admin(`posts/${post.id}/review`,{action:'escalate',reason:'Check later'})).status,200);
  assert.equal((await read(photo)).status,404);
  const approval=await admin(`posts/${post.id}/review`,{action:'approve',noNudityConfirmed:true});
  assert.equal(approval.status,200,await approval.clone().text());
  assert.equal((await read(photo)).status,302);
  assert.equal((await thumbnail(video)).status,302);
  assert.ok(objects.has(photo.key)&&objects.has(video.key));

  const unreviewed=await complete('video/mp4');
  const unreviewedPost=(await (await create([unreviewed])).json()).post;
  assert.equal(unreviewedPost.status,'published');
  const rejection=await admin(`posts/${unreviewedPost.id}/review`,{action:'reject',reason:'Remove from the feed'});
  assert.equal(rejection.status,200,await rejection.clone().text());
  assert.equal((await read(unreviewed)).status,404);
  assert.equal((await thumbnail(unreviewed)).status,404);
  assert.equal(objects.has(unreviewed.key),false);
  assert.equal(objects.has(unreviewed.posterKey),false);

  const individual=await complete('image/png');
  const individualPost=(await (await create([individual])).json()).post;
  assert.equal(individualPost.status,'published');
  const rejectAttachment=await admin(`cases/${individual.caseId}/reject`,{reason:'Remove this attachment'});
  assert.equal(rejectAttachment.status,200,await rejectAttachment.clone().text());
  assert.equal((await read(individual)).status,404);
  assert.equal(objects.has(individual.key),false);
  assert.equal((await sql`select publication_state from public_posts where id=${individualPost.id}`)[0].publication_state,'removed');

  const blocked=await complete('image/png',{result:{...approved,flagged:true,categories:{'sexual/minors':true}}});
  const blockedPost=(await (await create([blocked])).json()).post;
  assert.equal(blockedPost.status,'held');
  assert.equal((await read(blocked)).status,404);
  assert.equal((await sql`select count(*)::int total from moderation_cases where media_id=${blocked.id} and restricted`)[0].total,1);

  const unavailable=await complete('image/png',{result:new Error('moderation unavailable')});
  assert.equal((await (await create([unavailable])).json()).post.status,'held');
  const priorCalls=moderationCalls.length;
  await complete('image/png',{purpose:'profile_photo'});
  const preRestricted=await complete('image/png',{preRestricted:true});
  assert.equal(moderationCalls.length,priorCalls,'profile photos and restricted media keep their prior review path');
  assert.equal((await (await create([preRestricted])).json()).post.status,'held');

  process.env.POST_MEDIA_BEFORE_REVIEW='false';
  const manual=await complete('video/mp4');
  assert.equal((await (await create([manual])).json()).post.status,'held');
});
