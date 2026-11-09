import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {neonConfig} from '@neondatabase/serverless';
import {handleAdminBetaInvitations,handlePublicBeta,normalizeAccessCode,makeAccessCode,accessCodeHash,redeemAccessCode} from './beta-invitations.mjs';
import {digest,registerBetaAccount,issueWaitlistSession,qualifyReferral,referralDecision,referralEmailIdentity} from './beta-membership.mjs';
import {publicSession,handlePublicAuth} from './public-auth.mjs';
import {handleBetaAccess} from './beta-access.mjs';

test('access-code normalization and referral classification',()=>{
  const code=makeAccessCode();
  assert.equal(code.raw.length,6);
  assert.match(code.formatted,/^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  assert.equal(normalizeAccessCode(code.formatted.toLowerCase()),code.raw);
  assert.equal(normalizeAccessCode(' '+code.raw+' '),code.raw);
  assert.equal(normalizeAccessCode('RB-ABCDE-FGHJK-LMNPQ-RSTUV'),'ABCDEFGHJKLMNPQRSTUV');
  assert.equal(normalizeAccessCode('invalid'),null);assert.equal(normalizeAccessCode('0'.repeat(20)),null);
  assert.equal(referralEmailIdentity('M.e+new@gmail.com'),'me@gmail.com');assert.notEqual(referralEmailIdentity('m.e@company.com'),referralEmailIdentity('me@company.com'));
  assert.equal(referralDecision({sameEmail:true}).status,'rejected');assert.equal(referralDecision({sameDevice:true}).status,'review');assert.equal(referralDecision({recentSharedNetwork:true}).status,'review');assert.equal(referralDecision({}).status,'qualified');
});

test('beta invitation lifecycle, atomic capacity, private access, referrals, and permanent deletion',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());const directory=new URL('./migrations/',import.meta.url);
  for(const name of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort())await db.exec(await readFile(new URL(name,directory),'utf8'));
  const sql=async(strings,...values)=>(await db.query(strings.reduce((q,part,index)=>q+(index?'$'+index:'')+part,''),values)).rows;
  const env={PUBLIC_APP_ORIGIN:'https://rebur.test',ADMIN_ORIGIN:'https://admin.rebur.test',DATABASE_URL:'postgres://test:test@invitations.test/rebur',RESEND_API_KEY:'unused-test-secret',EMAIL_CODE_SECRET:'invitation-test-only-signing-key-long-enough'};
  const previous=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]])),oldFetch=neonConfig.fetchFunction;Object.assign(process.env,env);
  t.after(()=>{neonConfig.fetchFunction=oldFetch;for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  neonConfig.fetchFunction=async(_url,{body})=>{const {query,params}=JSON.parse(body),{fields,rows}=await db.query(query,params,{rowMode:'array',serializers:{16:String,17:String,114:String,3802:String},parsers:{17:String,1009:String,1184:String,114:String,3802:String}});return Response.json({fields,rows:rows.map(row=>row.map(value=>value===null?null:String(value)))});};
  for(const [subject,role] of [['owner','admin'],['reviewer','moderator']]){
    await sql`insert into admin_principals(subject,email) values (${subject},${subject+'@rebur.test'})`;
    await sql`insert into admin_role_grants(subject,role,granted_by) values (${subject},${role},'test')`;
    await sql`insert into admin_sessions(token_hash,subject,expires_at) values (${digest(subject)},${subject},now()+interval '1 hour')`;
  }
  const req=(path,method='GET',body,cookie='',network='198.51.100.1',origin=env.PUBLIC_APP_ORIGIN)=>new Request(new URL(path,origin),{method,headers:{origin,cookie,'x-forwarded-for':network,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const admin=(path='',method='GET',body,actor='owner')=>{const request=req('/api/admin/beta-'+path,method,body,'rebur_admin_session='+actor,'198.51.100.1',env.ADMIN_ORIGIN);return handleAdminBetaInvitations(request,new URL(request.url),{sql});};
  const beta=(path,method='GET',body,cookie='',network)=>{const request=req('/api/beta/'+path,method,body,cookie,network);return handlePublicBeta(request,new URL(request.url),{sql,rateLimit:async()=>{}});};
  const user=async(name,verified=true)=>{const [a]=await sql`insert into user_accounts(username,email,email_verified_at,beta_access) values (${name},${name+'@example.test'},case when ${verified} then now() else null end,'pending') returning id,username`;return a;};
  const waitingCookie=async(a,device=randomBytes(32).toString('base64url'),network='198.51.100.1')=>(await issueWaitlistSession(sql,req('/', 'GET',undefined,'rebur_beta_device='+device,network),a)).map(cookie=>cookie.split(';')[0]).join('; ');
  let created,claimants;
  await t.test('admin controls, one-time secret, input bounds and origin checks',async()=>{
    await assert.rejects(admin('codes','POST',{label:'Private',maxUses:2},'reviewer'),e=>e.status===403);
    for(const maxUses of [0,-1,1.5,10001])await assert.rejects(admin('codes','POST',{label:'Bad',maxUses}),e=>e.status===400);
    const response=await admin('codes','POST',{label:'Launch group',maxUses:2});assert.equal(response.status,201);created=await response.json();
    const list=await (await admin('codes')).json();assert.equal(list.codes[0].label,'Launch group');assert.equal('code_hash' in list.codes[0],false);assert.equal('code' in list.codes[0],false);
    const [stored]=await sql`select code_hash from beta_access_codes where id=${created.entry.id}`;assert.deepEqual(Buffer.from(stored.code_hash),accessCodeHash(normalizeAccessCode(created.code)));
    const hostile=req('/api/beta/context','POST',{},'');hostile.headers.set('origin','https://evil.test');await assert.rejects(handlePublicBeta(hostile,new URL(hostile.url),{sql}),e=>e.status===403);
    const guestContext=await beta('context','POST',{});
    assert.equal(guestContext.status,404);
    assert.equal(guestContext.headers.has('set-cookie'),false);
  }).catch(error=>{throw error;});
  await t.test('narrow waitlist session cannot authenticate public actions; capacity is atomic',async()=>{
    claimants=await Promise.all(['one','two','three','four'].map(n=>user('claim_'+n)));const cookie=await waitingCookie(claimants[0]);
    await assert.rejects(publicSession(req('/', 'GET',undefined,cookie)),e=>e.status===401);
    const status=await (await beta('status','GET',undefined,cookie)).json();assert.equal(status.approved,false);assert.match(status.referralUrl,/\?ref=[A-Za-z0-9_-]{24}$/);
    const results=await Promise.allSettled(claimants.map(a=>redeemAccessCode(sql,a.id,accessCodeHash(normalizeAccessCode(created.code)))));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,2);assert.ok(results.filter(r=>r.status==='rejected').every(r=>r.reason.status===409));
    const [row]=await sql`select used_count from beta_access_codes where id=${created.entry.id}`;assert.equal(row.used_count,2);
    const granted=await sql`select id from user_accounts where beta_access='approved'`;assert.equal(granted.length,2);
    await redeemAccessCode(sql,granted[0].id,accessCodeHash(normalizeAccessCode(created.code)));
    assert.equal((await sql`select used_count from beta_access_codes where id=${created.entry.id}`)[0].used_count,2,'repeat approval never consumes another slot');
    assert.equal((await sql`select count(*)::int n from public_sessions`)[0].n,0,'codes do not bypass sign-in or two-step');
    await sql`update user_accounts set beta_access='pending' where id=${granted[0].id}`;
    await assert.rejects(redeemAccessCode(sql,granted[0].id,accessCodeHash(normalizeAccessCode(created.code))),/already used/);
  });
  await t.test('disable, hard-delete, no retained code metadata, and clear failed claims',async()=>{
    const fresh=await (await admin('codes','POST',{label:'Disposable code',maxUses:3})).json(),raw=normalizeAccessCode(fresh.code),a=await user('disabled_claim'),cookie=await waitingCookie(a);
    await admin('codes/'+fresh.entry.id,'PATCH',{disabled:true});await assert.rejects(beta('redeem','POST',{code:fresh.code},cookie),/disabled/);
    await admin('codes/'+fresh.entry.id,'PATCH',{disabled:false});const success=await beta('redeem','POST',{code:fresh.code},cookie);assert.equal(success.status,200);assert.equal(success.headers.has('set-cookie'),false);
    await admin('codes/'+fresh.entry.id,'DELETE');assert.equal((await sql`select count(*)::int n from beta_access_codes where id=${fresh.entry.id}`)[0].n,0);assert.equal((await sql`select count(*)::int n from beta_code_redemptions where code_id=${fresh.entry.id}`)[0].n,0);
    assert.equal((await sql`select beta_access from user_accounts where id=${a.id}`)[0].beta_access,'approved');
    const other=await user('unknown_claim'),otherCookie=await waitingCookie(other);await assert.rejects(beta('redeem','POST',{code:fresh.code},otherCookie),/does not exist/);
    assert.equal((await beta('redeem','POST',{code:'oops'},otherCookie)).status,404);
    const unverified=await user('unverified_claim',false);await assert.rejects(redeemAccessCode(sql,unverified.id,accessCodeHash(normalizeAccessCode(created.code))),e=>e.status===403);
    await sql`update user_accounts set status='banned' where id=${other.id}`;await assert.rejects(beta('redeem','POST',{code:created.code},otherCookie),e=>e.status===401);
    const audits=JSON.stringify(await sql`select * from audit_events where event_type like 'beta_code_%'`);for(const value of [fresh.entry.id,fresh.code,raw,accessCodeHash(raw).toString('hex'),'Disposable code'])assert.equal(audits.includes(value),false,'deleted code details do not survive in application audit');
    await assert.rejects(admin('codes?page=-1'),e=>e.status===400);
  });
  let inviter,referralToken,device;
  const enroll=async(name,{device:browser=randomBytes(32).toString('base64url'),network='203.0.113.9',email=name+'@example.test',referral=referralToken}={})=>{
    const result=await registerBetaAccount(sql,req('/','GET',undefined,'rebur_beta_device='+browser,network),{username:name,name,email,passwordHash:'not-a-login-hash',termsVersion:'test',referral});return result.rows[0];
  };
  const verify=async a=>{await sql`update user_accounts set email_verified_at=now() where id=${a.id}`;await qualifyReferral(sql,a.id);return (await sql`select * from beta_referrals where referred_account_id=${a.id}`)[0];};
  await t.test('referrals require new verified signups and move the inviter ahead in the waitlist',async()=>{
    inviter=await user('inviter');device=randomBytes(32).toString('base64url');const cookie=await waitingCookie(inviter,device,'198.51.100.100');const status=await (await beta('status','GET',undefined,cookie,'198.51.100.100')).json();referralToken=new URL(status.referralUrl).searchParams.get('ref');
    const referred=await enroll('real_friend');assert.equal((await sql`select status from beta_referrals where referred_account_id=${referred.id}`)[0].status,'pending_verification');await qualifyReferral(sql,referred.id);assert.equal((await sql`select status from beta_referrals where referred_account_id=${referred.id}`)[0].status,'pending_verification');
    assert.equal((await verify(referred)).status,'qualified');await qualifyReferral(sql,referred.id);assert.equal((await sql`select count(*)::int n from beta_referrals where referred_account_id=${referred.id}`)[0].n,1);
    const updated=await (await beta('status','GET',undefined,cookie,'198.51.100.100')).json();assert.equal(updated.qualifiedReferrals,1);assert.equal(updated.approved,false);
    const request=req('/api/admin/beta-waitlist','GET',undefined,'rebur_admin_session=owner','198.51.100.1',env.ADMIN_ORIGIN);const list=await (await handleBetaAccess(request,new URL(request.url),{sql})).json();assert.equal(list.accounts[0].id,inviter.id);assert.equal(list.accounts[0].referral_count,1);
    const duplicate=await enroll('real_friend');assert.equal(duplicate,undefined);assert.equal((await sql`select count(*)::int n from beta_referrals where referrer_account_id=${inviter.id}`)[0].n,1);
  });
  await t.test('same browser/network/time and missing context need review; Gmail aliases get no credit',async()=>{
    const shared=await enroll('same_browser',{device});assert.equal((await verify(shared)).status,'review');
    const housemate=await enroll('same_wifi',{network:'198.51.100.100'});const related=await verify(housemate);assert.equal(related.status,'review');assert.ok(related.risk_reasons.includes('related_signup_pattern'));assert.equal((await sql`select status from user_accounts where id=${housemate.id}`)[0].status,'active','a shared network does not ban a signup');
    await admin('referrals/'+housemate.id+'/qualify','POST',{reason:'Confirmed a separate person.'});assert.equal((await sql`select status from beta_referrals where referred_account_id=${housemate.id}`)[0].status,'qualified');
    await admin('referrals/'+housemate.id+'/reject','POST',{reason:'Remove referral credit.'});assert.equal((await sql`select status from beta_referrals where referred_account_id=${housemate.id}`)[0].status,'rejected');
    await sql`update user_accounts set email='m.e@gmail.com' where id=${inviter.id}`;const alias=await enroll('same_inbox',{email:'me+second@gmail.com'});assert.equal((await verify(alias)).status,'rejected');
    const missing=await enroll('missing_context',{network:''});assert.equal((await verify(missing)).status,'review');
    const signals=JSON.stringify(await sql`select * from beta_signup_signals`);assert.equal(signals.includes(device),false);assert.equal(signals.includes('198.51.100.100'),false);
    await assert.rejects(admin('referrals/'+shared.id+'/qualify','POST',{reason:'No permission.'},'reviewer'),e=>e.status===403);
  });
  await t.test('referral attribution is first-touch, not mutable on existing accounts; waitlist logout revokes access',async()=>{
    const alt=await user('other_inviter'),altCookie=await waitingCookie(alt),altStatus=await (await beta('status','GET',undefined,altCookie)).json(),altToken=new URL(altStatus.referralUrl).searchParams.get('ref');
    // Continue honoring first-touch cookies issued before guest cookie collection ended.
    const request=req('/','GET',undefined,'rebur_beta_referral='+referralToken,'192.0.2.20');const result=await registerBetaAccount(sql,request,{username:'first_touch',name:'First touch',email:'first@example.test',passwordHash:'unused',termsVersion:'test',referral:altToken});assert.equal((await sql`select referrer_account_id from beta_referrals where referred_account_id=${result.rows[0].id}`)[0].referrer_account_id,inviter.id);
    const oldRef=await sql`select count(*)::int n from beta_referrals`;await beta('context','POST',{referral:altToken},altCookie);assert.equal((await sql`select count(*)::int n from beta_referrals`)[0].n,oldRef[0].n);
    const logout=req('/api/auth/logout','POST',{},altCookie);assert.equal((await handlePublicAuth(logout,new URL(logout.url))).status,204);await assert.rejects(beta('status','GET',undefined,altCookie),e=>e.status===401);
  });
});
