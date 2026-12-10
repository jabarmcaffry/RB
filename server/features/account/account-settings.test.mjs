import assert from 'node:assert/strict';
import test from 'node:test';
import legalVersion from '../../../src/features/legal/legal-version.json' with {type:'json'};
import {createHash,randomUUID,scryptSync} from 'node:crypto';
import {Readable} from 'node:stream';
import {PGlite} from '@electric-sql/pglite';
import {applyTestMigrations} from '../../test-support/migrations.mjs';
import {neonConfig} from '@neondatabase/serverless';
import {handlePublicAccount} from '../../http/public-api/account.mjs';
import {processDueAccountDeletions} from './deletion.mjs';
import {handlePublicAuth} from '../../http/public-api/auth.mjs';

test('email and password changes, media export, and scheduled deletion work end to end',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  await applyTestMigrations(db);
  assert.equal((await db.query("select count(*)::int n from information_schema.tables where table_name='public_direct_messages'")).rows[0].n,0);
  assert.equal((await db.query("select count(*)::int n from information_schema.columns where table_name='public_profiles' and column_name='allow_messages'")).rows[0].n,0);
  const origin='https://rebur.test',vars={PUBLIC_APP_ORIGIN:origin,DATABASE_URL:'postgres://test:test@account.test/rebur',EMAIL_FROM:'Rebur <test@rebur.test>',RESEND_API_KEY:'test-key'};
  const priorEnv=Object.fromEntries(Object.keys(vars).map(key=>[key,process.env[key]])),priorFetch=neonConfig.fetchFunction;
  Object.assign(process.env,vars);
  t.after(()=>{neonConfig.fetchFunction=priorFetch;for(const [key,value] of Object.entries(priorEnv)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  neonConfig.fetchFunction=async(_url,{body})=>{
    const {query,params}=JSON.parse(body),{fields,rows}=await db.query(query,params,{rowMode:'array',serializers:{16:String,17:String,114:String,3802:String},parsers:{17:String,1009:String,114:String,1184:String,3802:String}});
    return Response.json({fields,rows:rows.map(row=>row.map(value=>value===null?null:String(value)))});
  };
  const account=randomUUID(),originalPassword='initial secure test password',newPassword='new secure test password 2026';
  const salt=Buffer.alloc(16,7),digest=scryptSync(originalPassword,salt,64,{N:65536,r:8,p:1,maxmem:128*1024*1024});
  const passwordHash=`scrypt$65536$8$1$${salt.toString('hex')}$${digest.toString('hex')}`;
  const token='primary-session',otherToken='other-session';
  await db.query(`insert into user_accounts(beta_access,id,username,display_name,email,password_hash,email_verified_at,terms_accepted_at,terms_version)
    values ('approved',$1,'testaccount','Test Account','test@rebur.test',$2,now(),now(),$3)`,[account,passwordHash,legalVersion.version]);
  const ssrPostId=randomUUID();
  await db.query(`insert into public_posts(id,account_id,body,publication_state,published_at)
    values ($1,$2,'Server-rendered post','published',now())`,[ssrPostId,account]);
  for(const session of [token,otherToken])await db.query('insert into public_sessions(token_hash,account_id,expires_at) values ($1,$2,now()+interval \'1 day\')',[createHash('sha256').update(session).digest(),account]);
  const sessionCookie=`rebur_public_session=${token}`;
  const {loadRouteData}=await import('../../../src/app/route-data.server.ts');
  const routeData=await loadRouteData(new Request(new URL('/@testaccount',origin),{headers:{cookie:sessionCookie}}));
  assert.equal(routeData.session.user.email,'test@rebur.test');
  assert.equal(routeData.profile.profile.username,'testaccount');
  assert.ok(routeData.content.posts.some(post=>post.id===ssrPostId));
  assert.ok(routeData.contentKey);
  const authCall=async(path,body)=>{
    const url=new URL(path,origin),request=new Request(url,{method:'POST',headers:{origin,cookie:sessionCookie,'content-type':'application/json'},body:JSON.stringify(body)});
    return handlePublicAuth(request,url);
  };
  const sent=[];
  t.mock.method(globalThis,'fetch',async(_url,{body})=>{sent.push(JSON.parse(body));return Response.json({id:'test-mail'});});

  const passwordChange=await authCall('/api/auth/password/change',{currentPassword:originalPassword,newPassword});
  assert.equal(passwordChange.status,200);
  assert.equal((await db.query('select revoked_at from public_sessions where token_hash=$1',[createHash('sha256').update(otherToken).digest()])).rows[0].revoked_at!==null,true);
  assert.equal((await db.query('select revoked_at from public_sessions where token_hash=$1',[createHash('sha256').update(token).digest()])).rows[0].revoked_at,null);
  assert.equal((await authCall('/api/auth/password/change',{currentPassword:originalPassword,newPassword:'another new secure password'})).status,403);

  const emailChange=await authCall('/api/auth/email-change',{email:'updated@rebur.test',password:newPassword});
  assert.equal(emailChange.status,202,JSON.stringify(await emailChange.clone().json()));
  assert.equal((await db.query('select email from user_accounts where id=$1',[account])).rows[0].email,'test@rebur.test','the current email remains until verification');
  const verificationToken=sent.at(-1).text.match(/token=([A-Za-z0-9_-]{43})/)?.[1];
  assert.ok(verificationToken);
  const confirmUrl=new URL('/api/auth/email-change/confirm?token='+verificationToken,origin);
  const confirmation=await handlePublicAuth(new Request(confirmUrl),confirmUrl);
  assert.equal(confirmation.status,200);
  const submitted=await handlePublicAuth(new Request(confirmUrl,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:verificationToken})}),confirmUrl);
  assert.equal(submitted.status,200);
  assert.equal((await db.query('select email from user_accounts where id=$1',[account])).rows[0].email,'updated@rebur.test');
  assert.equal((await db.query('select count(*)::int n from public_sessions where account_id=$1 and revoked_at is null',[account])).rows[0].n,0,'email confirmation ends existing sessions');

  const mediaId=randomUUID(),postId=randomUUID();
  await db.query(`insert into media_assets(id,account_id,quarantine_key,approved_key,content_type,byte_size,state,purpose)
    values ($1,$2,$3,$4,'image/png',4,'published','post')`,[mediaId,account,`quarantine/${mediaId}`,`approved/${mediaId}`]);
  await db.query("update media_assets set processing_version='image-metadata-stripped-v1' where id=$1",[mediaId]);
  await db.query(`insert into public_posts(id,account_id,body,publication_state,published_at)
    values ($1,$2,'A post with media','published',now())`,[postId,account]);
  await db.query(`insert into public_post_media(post_id,media_id,position,display_name) values ($1,$2,0,'image.png')`,[postId,mediaId]);
  const exportToken='export-session';
  await db.query('insert into public_sessions(token_hash,account_id,expires_at) values ($1,$2,now()+interval \'1 day\')',[createHash('sha256').update(exportToken).digest(),account]);
  await db.query("insert into public_push_subscriptions(account_id,endpoint,p256dh,auth_secret) values ($1,'https://fcm.googleapis.com/fcm/send/private-endpoint','public-key-that-must-not-export','secret-auth-that-must-not-export')",[account]);
  await db.query("insert into public_post_engagement(post_id,account_id,kind,context,event_day) values ($1,$2,'impression','search:private query',current_date)",[postId,account]);
  const mediaRequest=new Request(new URL('/api/account/export',origin),{headers:{cookie:`rebur_public_session=${exportToken}`}});
  const exported=await handlePublicAccount(mediaRequest,new URL(mediaRequest.url),{
    readApprovedObject:async key=>({Body:Readable.from(Buffer.from(key===`approved/${mediaId}`?'metadata-stripped image':'wrong'))}),
  });
  assert.equal(exported.headers.get('content-type'),'application/zip');
  const zip=Buffer.from(await exported.arrayBuffer()),files=new Map();
  for(let offset=zip.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]));offset>=0&&zip.readUInt32LE(offset)===0x02014b50;){
    const compressedSize=zip.readUInt32LE(offset+20),nameLength=zip.readUInt16LE(offset+28),extraLength=zip.readUInt16LE(offset+30),commentLength=zip.readUInt16LE(offset+32),localOffset=zip.readUInt32LE(offset+42);
    const name=zip.toString('utf8',offset+46,offset+46+nameLength),localNameLength=zip.readUInt16LE(localOffset+26),localExtraLength=zip.readUInt16LE(localOffset+28),start=localOffset+30+localNameLength+localExtraLength;
    files.set(name,zip.toString('utf8',start,start+compressedSize));offset+=46+nameLength+extraLength+commentLength;
  }
  assert.equal(files.get(`media/${mediaId}.png`),'metadata-stripped image');
  const exportPayload=JSON.parse(files.get('rebur-account.json'));
  assert.ok(exportPayload.account);
  assert.equal(exportPayload.engagement[0].context,'search:private query');
  assert.equal(exportPayload.pushServices[0].serviceHost,'fcm.googleapis.com');
  assert.equal(JSON.stringify(exportPayload).includes('private-endpoint'),false);
  assert.equal(JSON.stringify(exportPayload).includes('must-not-export'),false);
  assert.equal(JSON.stringify(exportPayload).includes(passwordHash),false);
  assert.equal(JSON.parse(files.get('media-manifest.json'))[0].file,`media/${mediaId}.png`);

  const deletionUrl=new URL('/api/account/deletion',origin),currentToken='deletion-session';
  await db.query('insert into public_sessions(token_hash,account_id,expires_at) values ($1,$2,now()+interval \'1 day\')',[createHash('sha256').update(currentToken).digest(),account]);
  const deletionCookie=`rebur_public_session=${currentToken}`;
  const deletionRequest=(method,password)=>new Request(deletionUrl,{method,headers:{cookie:deletionCookie,'content-type':'application/json',origin},body:JSON.stringify({password})});
  const scheduled=await handlePublicAccount(deletionRequest('POST',newPassword),deletionUrl);
  assert.equal(scheduled.status,200);
  const deadline=(await scheduled.json()).deletion.scheduledFor;
  assert.ok(Date.parse(deadline)>Date.now()+29*24*60*60_000);
  assert.equal((await handlePublicAccount(deletionRequest('DELETE','wrong password'),deletionUrl)).status,403);
  assert.equal((await handlePublicAccount(deletionRequest('DELETE',newPassword),deletionUrl)).status,200);
  await handlePublicAccount(deletionRequest('POST',newPassword),deletionUrl);
  await db.query('update account_deletion_requests set scheduled_for=now()-interval \'1 second\' where account_id=$1',[account]);
  const deletionSql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  await assert.rejects(processDueAccountDeletions({
    sql:deletionSql,approvedBucket:()=> 'approved-bucket',quarantineBucket:()=> 'quarantine-bucket',
    deleteObject:async()=>{throw new Error('Temporary storage failure');},
  }),/Temporary storage failure/);
  assert.equal((await db.query('select status from user_accounts where id=$1',[account])).rows[0].status,'active','failed storage cleanup must not deactivate the account');
  assert.equal((await db.query('select status from account_deletion_requests where account_id=$1',[account])).rows[0].status,'pending','failed work stays retryable');
  const removed=[];
  const processed=await processDueAccountDeletions({
    sql:deletionSql,
    approvedBucket:()=> 'approved-bucket',quarantineBucket:()=> 'quarantine-bucket',
    deleteObject:async(bucket,key)=>removed.push({bucket,key}),
  });
  assert.equal(processed,1);
  assert.deepEqual(removed.sort((a,b)=>a.key.localeCompare(b.key)),[
    {bucket:'approved-bucket',key:`approved/${mediaId}`},{bucket:'quarantine-bucket',key:`quarantine/${mediaId}`},
  ]);
  assert.equal((await db.query('select status,username,email from user_accounts where id=$1',[account])).rows[0].status,'suspended');
  assert.equal((await db.query('select count(*)::int n from public_posts where account_id=$1',[account])).rows[0].n,0);
  assert.equal((await db.query('select state,approved_key from media_assets where id=$1',[mediaId])).rows[0].approved_key,null);
  assert.equal((await db.query('select status from account_deletion_requests where account_id=$1',[account])).rows[0].status,'completed');
});
