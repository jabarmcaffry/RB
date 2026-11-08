import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {neonConfig} from '@neondatabase/serverless';
import {handlePublicAuth,publicSession} from './public-auth.mjs';
import {handleBetaAccess} from './beta-access.mjs';
import {handlePublicSocial} from './public-social.mjs';
import {createPublicPost,listPublicPosts} from './public-posts.mjs';
import {beginLogin} from './admin-auth.mjs';

test('beta signup reserves identity without account access; only admins can release verified members',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());const directory=new URL('./migrations/',import.meta.url),legacy=randomUUID(),unverifiedLegacy=randomUUID();
  for(const name of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort()){
    if(name==='029_beta_waitlist.sql'){
      await db.query("insert into user_accounts(id,username,email,email_verified_at) values ($1,'existing','existing@example.test',now()),($2,'unfinished','unfinished@example.test',null)",[legacy,unverifiedLegacy]);
    }
    await db.exec(await readFile(new URL(name,directory),'utf8'));
  }
  assert.equal((await db.query('select beta_access from user_accounts where id=$1',[legacy])).rows[0].beta_access,'approved');
  assert.equal((await db.query('select beta_access from user_accounts where id=$1',[unverifiedLegacy])).rows[0].beta_access,'pending');
  const sql=async(strings,...values)=>(await db.query(strings.reduce((q,part,index)=>q+(index?'$'+index:'')+part,''),values)).rows;
  const env={PUBLIC_APP_ORIGIN:'https://rebur.test',ADMIN_ORIGIN:'https://admin.rebur.test',ADMIN_EMAIL_DOMAIN:'rebur.test',DATABASE_URL:'postgres://test:test@beta.test/rebur',EMAIL_FROM:'Rebur <no-reply@rebur.test>',RESEND_API_KEY:'unused-test-key',EMAIL_CODE_SECRET:'beta-test-only-signing-key-long-enough-for-codes'};
  const previous=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]])),previousFetch=neonConfig.fetchFunction;Object.assign(process.env,env);
  t.after(()=>{neonConfig.fetchFunction=previousFetch;for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  neonConfig.fetchFunction=async(_url,{body})=>{
    const {query,params}=JSON.parse(body),{fields,rows}=await db.query(query,params,{rowMode:'array',serializers:{16:String,17:String,114:String,3802:String},parsers:{17:String,1009:String,1184:String,114:String,3802:String}});
    return Response.json({fields,rows:rows.map(row=>row.map(value=>value===null?null:String(value)))});
  };
  const mails=[];t.mock.method(globalThis,'fetch',async(url,{body})=>{assert.equal(url,'https://api.resend.com/emails');mails.push(JSON.parse(body));return Response.json({id:'mail'});});
  const call=async(path,body,cookie='')=>{const url=new URL('/api/auth/'+path,env.PUBLIC_APP_ORIGIN);return handlePublicAuth(new Request(url,{method:body?'POST':'GET',headers:{origin:url.origin,cookie,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),url);};
  for(const [subject,role] of [['reviewer','admin'],['moderator','moderator']]){
    await sql`insert into admin_principals(subject,email) values (${subject},${subject+'@rebur.test'})`;
    await sql`insert into admin_role_grants(subject,role,granted_by) values (${subject},${role},'test')`;
    await sql`insert into admin_sessions(token_hash,subject,expires_at) values (${createHash('sha256').update(subject).digest()},${subject},now()+interval '1 hour')`;
  }
  const admin=(path='',body,subject='reviewer',sendMail)=>{const url=new URL('/api/admin/beta-waitlist'+path,env.ADMIN_ORIGIN);return handleBetaAccess(new Request(url,{method:body?'POST':'GET',headers:{origin:url.origin,cookie:'rebur_admin_session='+subject,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),url,{sql,...(sendMail?{sendMail}:{})});};
  await assert.rejects(admin('',undefined,'moderator'),error=>error.status===403);
  const registration={name:'New Member',username:'new_member',email:'member@example.test',password:'private test passphrase',acceptTerms:true,beta_access:'approved',status:'active'};
  const signup=await call('signup',registration);assert.equal(signup.status,202);assert.doesNotMatch(signup.headers.get('set-cookie')||'',/rebur_public_session=[^;]/);
  const [account]=await sql`select id,beta_access,password_hash from user_accounts where username='new_member'`;
  assert.equal(account.beta_access,'pending');assert.notEqual(account.password_hash,registration.password);
  assert.equal((await call('signup',{...registration,email:'different@example.test'})).status,409,'the reserved username cannot be claimed twice');
  assert.equal((await admin('/'+account.id+'/approve',{reason:'Invite tester.'})).status,409,'unverified registrations cannot be released');
  const verification=mails[0].text.match(/token=([A-Za-z0-9_-]{43})/)[1];
  const verifyUrl=new URL('/api/auth/verify',env.PUBLIC_APP_ORIGIN);
  const landingUrl=new URL(verifyUrl);
  landingUrl.searchParams.set('token',verification);
  const landing=await handlePublicAuth(new Request(landingUrl),landingUrl);
  assert.equal(landing.status,200);
  assert.equal(landing.headers.get('cache-control'),'no-store');
  assert.equal(landing.headers.get('referrer-policy'),'strict-origin');
  assert.match(await landing.text(),/<link rel="stylesheet" href="\/account-action\.css">/);
  assert.equal((await sql`select email_verified_at from user_accounts where id=${account.id}`)[0].email_verified_at,null);
  const confirm=()=>handlePublicAuth(new Request(verifyUrl,{
    method:'POST',headers:{origin:verifyUrl.origin,'sec-fetch-site':'same-origin'},
    body:new URLSearchParams({token:verification}),
  }),verifyUrl);
  const confirmed=await confirm();
  assert.equal(confirmed.status,303);
  assert.equal(confirmed.headers.get('location'),'https://rebur.test/?waitlist=1');
  const waitlistCookie=confirmed.headers.getSetCookie().find(value=>value.startsWith('rebur_waitlist_session='));
  assert.match(waitlistCookie,/HttpOnly; SameSite=Lax; Max-Age=2592000; Secure/);
  const waitingCookie=waitlistCookie.split(';')[0];
  assert.deepEqual(await (await call('session',undefined,waitingCookie)).json(),{user:null,waitlisted:true});
  await assert.rejects(publicSession(new Request(env.PUBLIC_APP_ORIGIN,{headers:{cookie:waitingCookie}})),error=>error.status===401);
  assert.equal((await sql`select count(*)::int n from public_sessions where account_id=${account.id}`)[0].n,0);
  const usedLink=await confirm();
  assert.equal(usedLink.status,400);
  assert.match(await usedLink.text(),/<h1>This link is unavailable<\/h1>/);
  const credentials={identifier:'new_member',password:registration.password};
  const waiting=await call('login',credentials);assert.equal(waiting.status,202);assert.equal((await waiting.json()).waitlisted,true);assert.match(waiting.headers.get('set-cookie'),/rebur_waitlist_session=/);
  assert.equal((await call('login',{...credentials,password:'incorrect'})).status,401);
  const forged='test-session-created-before-approval';await sql`insert into public_sessions(token_hash,account_id,expires_at) values (${createHash('sha256').update(forged).digest()},${account.id},now()+interval '1 day')`;
  const cookie='rebur_public_session='+forged;
  await assert.rejects(publicSession(new Request(env.PUBLIC_APP_ORIGIN,{headers:{cookie}})),error=>error.status===401);
  await assert.rejects(createPublicPost(new Request(env.PUBLIC_APP_ORIGIN+'/api/posts',{method:'POST',headers:{origin:env.PUBLIC_APP_ORIGIN,cookie,'content-type':'application/json'},body:JSON.stringify({text:'Blocked until invited'})})),error=>error.status===401);
  const lookup=new URL('/api/profiles/new_member',env.PUBLIC_APP_ORIGIN);
  assert.equal((await handlePublicSocial(new Request(lookup),lookup,{sql})).status,404,'pending profiles do not become public on verification');
  const guestPost=randomUUID(),pendingPost=randomUUID();
  await sql`insert into public_posts(id,account_id,body,publication_state,published_at) values (${guestPost},${legacy},'Public guest browsing stays available.','published',now()),(${pendingPost},${account.id},'Must remain undiscoverable until approved.','published',now())`;
  const listUrl=new URL('/api/posts',env.PUBLIC_APP_ORIGIN),guestList=await listPublicPosts(new Request(listUrl),{sql});assert.equal(guestList.status,200,'guest browsing remains available');
  assert.deepEqual((await guestList.json()).posts.map(post=>post.id),[guestPost]);
  const before=mails.length;
  assert.equal((await admin('/'+account.id+'/approve',{reason:'Invited for beta testing.'})).status,200);
  assert.deepEqual(await (await call('session',undefined,waitingCookie)).json(),{user:null,waitlisted:true});
  assert.equal(mails.length,before+1);assert.match(mails.at(-1).subject,/beta access/);
  assert.equal((await admin('/'+account.id+'/approve',{reason:'Duplicate click.'})).status,200);assert.equal(mails.length,before+1,'repeat approval cannot send duplicate invitations');
  const approved=await call('login',credentials);assert.equal(approved.status,200);const signedInCookie=approved.headers.get('set-cookie').split(';')[0];
  assert.equal((await publicSession(new Request(env.PUBLIC_APP_ORIGIN,{headers:{cookie:signedInCookie}}))).id,account.id);
  await sql`update user_accounts set two_step_enabled=true where id=${account.id}`;
  const challenge=await (await call('login',credentials)).json(),code=mails.at(-1).text.match(/\b\d{6}\b/)[0];
  assert.equal((await admin('/'+account.id+'/revoke',{reason:'Pause this test invitation.'})).status,200);
  await assert.rejects(publicSession(new Request(env.PUBLIC_APP_ORIGIN,{headers:{cookie:signedInCookie}})),error=>error.status===401);
  assert.equal((await call('login/verify-code',{challengeId:challenge.challengeId,code})).status,401,'a pre-revocation code cannot reopen the account');
  assert.equal((await (await call('login',credentials)).json()).waitlisted,true);
  await sql`update user_accounts set status='banned' where id=${account.id}`;
  assert.equal((await admin('/'+account.id+'/approve',{reason:'Must not override a ban.'})).status,409);
  const audit=await sql`select event_type from audit_events where entity_id=${account.id} order by created_at`;
  assert.deepEqual(audit.map(row=>row.event_type),['beta_access_approved','beta_access_revoked']);
  // Staff can bootstrap the separate admin sign-in while their public account
  // is waiting. Company email ownership + password + OTP remain mandatory.
  await call('signup',{...registration,username:'company_staff',email:'staff@rebur.test'});
  const staffToken=mails.at(-1).text.match(/token=([A-Za-z0-9_-]{43})/)[1];await call('verify',{token:staffToken});
  const staffUrl=env.ADMIN_ORIGIN+'/api/admin/auth/login';
  assert.equal((await beginLogin(new Request(staffUrl,{method:'POST',headers:{origin:env.ADMIN_ORIGIN,'content-type':'application/json'},body:JSON.stringify({email:'staff@rebur.test',password:registration.password})}))).status,202);
  const waitingList=await (await admin()).json();assert.ok(waitingList.accounts.some(row=>row.username==='company_staff'));
  await sql`update user_accounts set status='active' where id=${account.id}`;
  const emailFailure=await admin('/'+account.id+'/approve',{reason:'Release with email delivery unavailable.'},'reviewer',async()=>{throw Error('Test mail outage');});
  assert.equal(emailFailure.status,200);assert.equal((await emailFailure.json()).notified,false);
  assert.equal((await sql`select beta_access from user_accounts where id=${account.id}`)[0].beta_access,'approved','notification failure cannot undo approval');
  await sql`insert into user_accounts(username,email) select 'waiting_'||n,'waiting_'||n||'@example.test' from generate_series(1,101) n`;
  const first=await (await admin()).json(),second=await (await admin('?page=1')).json();
  assert.equal(first.accounts.length,100);assert.equal(first.hasMore,true);assert.ok(second.accounts.length>0);assert.equal(first.accounts.some(a=>second.accounts.some(b=>a.id===b.id)),false);
  assert.equal((await admin('?page=-1')).status,400);
  assert.equal((await (await admin('?q=staff')).json()).accounts.length,1);
});
