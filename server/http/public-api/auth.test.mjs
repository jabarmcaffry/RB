import assert from 'node:assert/strict';
import test from 'node:test';
import legalVersion from '../../../src/features/legal/legal-version.json' with {type:'json'};
import { createHash,randomBytes,randomUUID,scryptSync } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import {applyTestMigrations} from '../../test-support/migrations.mjs';
import { neonConfig } from '@neondatabase/serverless';
import {handlePublicAuth,publicSession} from './auth.mjs';
import {handlePublicSocial} from './social.mjs';
import {loginCodeHash} from '../../features/auth/email-codes.mjs';
import {rateLimitScope} from '../../features/auth/rate-limit.mjs';
import { adminSession,beginLogin,resendAdminLoginCode,verifyAdminLoginCode } from '../../features/admin/auth.mjs';
import { handleAdminApi } from '../admin-api.mjs';

test('rate limits are scoped to normalized API routes and methods',()=>{
  const first='https://www.rebur.co/api/posts/11111111-1111-4111-8111-111111111111';
  const second='https://www.rebur.co/api/posts/22222222-2222-4222-8222-222222222222';
  assert.equal(rateLimitScope(new Request(first,{method:'DELETE'})),'DELETE:/api/posts/:id');
  assert.equal(rateLimitScope(new Request(second,{method:'DELETE'})),'DELETE:/api/posts/:id');
  assert.notEqual(rateLimitScope(new Request(first,{method:'DELETE'})),rateLimitScope(new Request('https://www.rebur.co/api/posts',{method:'POST'})));
  assert.notEqual(rateLimitScope(new Request(first,{method:'DELETE'})),rateLimitScope(new Request(first,{method:'PATCH'})));
});

test('account security flows require reauthentication, separate codes, and invalidate old credentials',async t=>{
  const db=await PGlite.create();
  t.after(()=>db.close());
  await applyTestMigrations(db);

  const origin='https://rebur.test',adminOrigin='https://admin.rebur.test';
  const variables={PUBLIC_APP_ORIGIN:origin,ADMIN_ORIGIN:adminOrigin,ADMIN_EMAIL_DOMAIN:'rebur.test',DATABASE_URL:'postgres://test:test@rebur.test/rebur',EMAIL_FROM:'Rebur <test@rebur.test>',RESEND_API_KEY:'unused-test-key',EMAIL_CODE_SECRET:'a separate dummy signing key for tests'};
  const previous=Object.fromEntries(Object.keys(variables).map(key=>[key,process.env[key]]));
  Object.assign(process.env,variables);
  const originalFetch=neonConfig.fetchFunction;
  t.after(()=>{
    neonConfig.fetchFunction=originalFetch;
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
  });
  neonConfig.fetchFunction=async(_url,{body})=>{
    const {query,params}=JSON.parse(body);
    const {fields,rows}=await db.query(query,params,{rowMode:'array',serializers:{16:String,17:String},parsers:{17:String,1009:String,1184:String}});
    return Response.json({fields,rows:rows.map(row=>row.map(value=>value===null?null:String(value)))});
  };

  const account=randomUUID(),password='current test password',salt=Buffer.alloc(16);
  const hash=scryptSync(password,salt,64,{N:65536,r:8,p:1,maxmem:128*1024*1024});
  const passwordHash=`scrypt$65536$8$1$${salt.toString('hex')}$${hash.toString('hex')}`;
  const token='test-session';
  await db.query(`insert into user_accounts(beta_access,id,username,email,password_hash,email_verified_at,terms_accepted_at,terms_version,two_step_enabled)
    values ('approved',$1,'tester','tester@rebur.test',$2,now(),now(),$3,true)`,[account,passwordHash,legalVersion.version]);
  await db.query("insert into public_sessions(token_hash,account_id,expires_at) values ($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest(),account]);
  await db.query("insert into login_email_challenges(id,account_id,audience,code_hash,expires_at,resend_after) values ('pending',$1,'public',$2,now()+interval '5 minutes',now())",[account,Buffer.alloc(32)]);

  const request=(url,body,headers={})=>new Request(url,{
    method:'POST',headers:{'content-type':'application/json',origin:new URL(url).origin,...headers},body:JSON.stringify(body),
  });
  const publicPost=(path,body,headers)=>{const url=new URL('/api/auth/'+path,origin);return handlePublicAuth(request(url,body,headers),url);};
  const update=(body,signedIn=true)=>publicPost('two-step',body,signedIn?{cookie:`rebur_public_session=${token}`}:{});
  const state=async()=>(await db.query("select two_step_enabled as enabled,(select used_at is not null from login_email_challenges where id='pending') as invalidated from user_accounts where id=$1",[account])).rows[0];

  await assert.rejects(update({enabled:false,password},false),error=>error.status===401);
  assert.equal((await update({enabled:false})).status,400);
  assert.equal((await update({enabled:false,password:'wrong password'})).status,403);
  assert.deepEqual(await state(),{enabled:true,invalidated:false});

  const disabled=await update({enabled:false,password});
  assert.equal(disabled.status,200);
  assert.deepEqual(await disabled.json(),{enabled:false});
  assert.deepEqual(await state(),{enabled:false,invalidated:true});

  assert.deepEqual(await (await update({enabled:true})).json(),{enabled:true});
  for(let attempt=0;attempt<3;attempt++)assert.equal((await update({enabled:false,password:'wrong password'})).status,403);
  await assert.rejects(publicPost('two-step',{enabled:false,password},{
    cookie:`rebur_public_session=${token}`,'x-forwarded-for':'203.0.113.1',
  }),error=>error.status===429);
  assert.equal((await state()).enabled,true);

  await assert.rejects(publicPost('login',{email:'tester@rebur.test',password},{origin:'https://elsewhere.test'}),error=>error.status===403);
  await assert.rejects(publicPost('login',{email:'tester@rebur.test',password},{'content-type':'text/plain'}),error=>error.status===415);

  const sent=[];
  let rejectMail=false;
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    assert.equal(url,'https://api.resend.com/emails');
    if(rejectMail)return Response.json({name:'service_unavailable'},{status:503});
    const {subject,text}=JSON.parse(body);
    sent.push({subject,code:text.match(/\b\d{6}\b/)?.[0],token:text.match(/token=([A-Za-z0-9_-]{43})/)?.[1]});
    return Response.json({id:'test-email'});
  });
  const credentials={email:'tester@rebur.test',password};
  const publicLogin=await publicPost('login',credentials);
  assert.equal(publicLogin.status,202);
  assert.equal(publicLogin.headers.has('set-cookie'),false);
  const {challengeId:publicId}=await publicLogin.json(),publicCode=sent.at(-1).code;
  const adminLogin=await beginLogin(request(adminOrigin+'/api/admin/auth/login',credentials));
  assert.equal(adminLogin.status,202);
  const {challengeId:adminId}=await adminLogin.json(),adminCode=sent.at(-1).code;
  assert.equal(sent.at(-1).subject,'Your Rebur Admin sign-in code');

  assert.equal((await publicPost('login/verify-code',{challengeId:adminId,code:adminCode})).status,401);
  assert.equal((await verifyAdminLoginCode(request(adminOrigin+'/api/admin/auth/login/verify-code',{challengeId:publicId,code:publicCode}))).status,401);
  await db.query("update login_email_challenges set resend_after=now()-interval '1 minute' where id in ($1,$2)",[publicId,adminId]);
  assert.equal((await publicPost('login/resend',{challengeId:adminId})).status,429);
  assert.equal((await resendAdminLoginCode(request(adminOrigin+'/api/admin/auth/login/resend',{challengeId:publicId}))).status,429);

  rejectMail=true;
  const failedResend=await publicPost('login/resend',{challengeId:publicId});
  assert.equal(failedResend.status,503);
  assert.ok((await failedResend.json()).resendAt>Date.now());
  assert.equal((await publicPost('login/resend',{challengeId:publicId})).status,429);
  rejectMail=false;
  const verified=await publicPost('login/verify-code',{challengeId:publicId,code:publicCode});
  assert.equal(verified.status,200);
  assert.equal((await publicPost('login/verify-code',{challengeId:publicId,code:publicCode})).status,401);
  const publicCookie=verified.headers.get('set-cookie').split(';')[0];
  assert.equal((await verified.clone().json()).user.verified,false);
  const publicSessionUrl=new URL('/api/auth/session',origin);
  const publicSessionResponse=await handlePublicAuth(new Request(publicSessionUrl,{headers:{cookie:publicCookie}}),publicSessionUrl);
  assert.equal((await publicSessionResponse.json()).user.verified,false);
  assert.equal((await publicSession(new Request(origin,{headers:{cookie:publicCookie}}))).id,account);

  const resendAdmin=()=>resendAdminLoginCode(request(adminOrigin+'/api/admin/auth/login/resend',{challengeId:adminId}));
  const deliveries=sent.length;
  const resendResults=await Promise.all([resendAdmin(),resendAdmin()]);
  assert.equal(resendResults.filter(response=>response.ok).length,1);
  assert.equal(sent.length,deliveries+1);
  const resentAdminCode=sent.at(-1).code;
  const adminVerified=await verifyAdminLoginCode(request(adminOrigin+'/api/admin/auth/login/verify-code',{challengeId:adminId,code:resentAdminCode}));
  assert.equal(adminVerified.status,200);
  const adminCookie=adminVerified.headers.get('set-cookie').split(';')[0];
  assert.deepEqual((await adminSession(new Request(adminOrigin,{headers:{cookie:adminCookie}}))).roles,['admin']);

  const target=randomUUID(),targetToken='target-session';
  await db.query("insert into user_accounts(beta_access,id,username,email,email_verified_at,terms_accepted_at,terms_version) values ('approved',$1,'target','target@rebur.test',now(),now(),$2)",[target,legalVersion.version]);
  await db.query("insert into public_sessions(token_hash,account_id,expires_at) values ($1,$2,now()+interval '1 day')",[createHash('sha256').update(targetToken).digest(),target]);
  const profileUrl=new URL('/api/profiles/target',origin);
  const readTargetProfile=async()=>{
    const response=await handlePublicSocial(new Request(profileUrl),profileUrl);
    assert.equal(response.status,200);
    return (await response.json()).profile;
  };
  assert.equal((await readTargetProfile()).verified,false,'email verification alone must not award the profile badge');
  const setProfileVerified=(verified,reason='Admin-awarded verification test',cookie=adminCookie)=>{
    const url=new URL(`/api/admin/users/${target}/profile-verification`,adminOrigin);
    return handleAdminApi(request(url,{verified,reason},{cookie}),url);
  };
  await assert.rejects(setProfileVerified(true,'Award without admin access',publicCookie),error=>error.status===401);
  await assert.rejects(setProfileVerified(true,''),error=>error.status===400);
  const granted=await setProfileVerified(true);
  assert.equal(granted.status,200);
  assert.equal((await granted.json()).user.verified,true);
  assert.equal((await readTargetProfile()).verified,true);
  assert.equal((await setProfileVerified(true)).status,409,'duplicate grants are rejected');
  const revoked=await setProfileVerified(false,'Verification no longer applies');
  assert.equal(revoked.status,200);
  assert.equal((await revoked.json()).user.verified,false);
  assert.equal((await readTargetProfile()).verified,false,'revocation removes the public badge');
  const verificationAudit=(await db.query("select event_type,reason,previous_value->>'verified' previous_verified,new_value->>'verified' next_verified from audit_events where entity_type='user_account' and entity_id=$1 order by id",[target])).rows;
  assert.equal(verificationAudit.length,2);
  assert.deepEqual(new Set(verificationAudit.map(row=>row.event_type)),new Set(['profile_verified','profile_verification_revoked']));
  assert.equal(verificationAudit.find(row=>row.event_type==='profile_verified').next_verified,'true');
  assert.equal(verificationAudit.find(row=>row.event_type==='profile_verification_revoked').previous_verified,'true');
  const enforce=action=>{
    const url=new URL(`/api/admin/users/${target}/${action}`,adminOrigin);
    return handleAdminApi(request(url,{reason:'Testing account enforcement'},{cookie:adminCookie}),url);
  };
  const targetRequest=new Request(origin,{headers:{cookie:`rebur_public_session=${targetToken}`}});
  assert.equal((await enforce('warn')).status,201);
  assert.equal((await publicSession(targetRequest)).status,'warned');
  assert.equal((await enforce('suspend')).status,201);
  await assert.rejects(publicSession(targetRequest),error=>error.status===401);
  assert.equal((await enforce('ban')).status,201);

  const actionToken=async(purpose,accountId=account)=>{
    const value=randomBytes(32).toString('base64url');
    await db.query("insert into email_action_tokens(token_hash,account_id,purpose,expires_at) values ($1,$2,$3,now()+interval '1 hour')",[createHash('sha256').update(value).digest(),accountId,purpose]);
    return value;
  };
  const staleVerification=await actionToken('verify_email');
  const staleResponse=await publicPost('verify',{token:staleVerification});
  assert.equal(staleResponse.status,400);
  assert.equal(staleResponse.headers.has('set-cookie'),false);

  const resetToken=await actionToken('reset_password'),secondReset=await actionToken('reset_password');
  const pending=await (await publicPost('login',credentials)).json(),pendingCode=sent.at(-1).code;
  const resetPassword='a different test password';
  const resetUrl=new URL('/api/auth/reset',origin);
  const reset=await handlePublicAuth(new Request(resetUrl,{
    method:'POST',headers:{origin,'sec-fetch-site':'same-origin'},
    body:new URLSearchParams({token:resetToken,password:resetPassword}),
  }),resetUrl);
  assert.equal(reset.status,200);
  assert.equal(reset.headers.has('set-cookie'),false);
  assert.equal((await publicPost('reset',{token:secondReset,password:'unused alternate password'})).status,400);
  await assert.rejects(publicSession(new Request(origin,{headers:{cookie:publicCookie}})),error=>error.status===401);
  await assert.rejects(adminSession(new Request(adminOrigin,{headers:{cookie:adminCookie}})),error=>error.status===401);
  assert.equal((await publicPost('login/verify-code',{challengeId:pending.challengeId,code:pendingCode})).status,401);
  assert.equal((await publicPost('login',credentials)).status,401);
  assert.equal((await publicPost('login',{...credentials,password:resetPassword})).status,202);

  await db.query("update admin_role_grants set revoked_at=now() where subject=$1 and role='admin'",[`email_account:${account}`]);
  const afterRevocation=await (await beginLogin(request(adminOrigin+'/api/admin/auth/login',{...credentials,password:resetPassword}))).json();
  assert.equal((await verifyAdminLoginCode(request(adminOrigin+'/api/admin/auth/login/verify-code',{
    challengeId:afterRevocation.challengeId,code:sent.at(-1).code,
  }))).status,401);
  assert.equal((await db.query("select count(*)::int as total from admin_role_grants where subject=$1 and revoked_at is null",[`email_account:${account}`])).rows[0].total,0);

  rejectMail=true;
  const signupEmail='new@rebur.test';
  const signup=await publicPost('signup',{email:signupEmail,username:'new_tester',name:'New Tester',password:'new tester password',birthday:'2000-06-26',acceptTerms:true,termsVersion:legalVersion.version});
  assert.equal(signup.status,503);
  assert.equal((await signup.json()).code,'verification_delivery_failed');
  rejectMail=false;
  const accountId=(await db.query('select id from user_accounts where email=$1',[signupEmail])).rows[0].id;
  const otherLink=await actionToken('verify_email',accountId);
  assert.equal((await publicPost('verification/resend',{email:signupEmail})).status,202);
  const firstLink=sent.at(-1).token;
  const confirm=await publicPost('verify',{token:firstLink});
  assert.equal(confirm.status,303);
  assert.equal(confirm.headers.get('location'),origin+'/?waitlist=1');
  assert.doesNotMatch(confirm.headers.get('set-cookie')||'',/rebur_public_session=[^;]/,'email verification alone must not grant beta access');
  assert.equal((await publicPost('verify',{token:otherLink})).status,400);
  await db.query("update user_accounts set beta_access='approved',beta_approved_at=now() where id=$1",[accountId]);
  const approvedLogin=await publicPost('login',{email:signupEmail,password:'new tester password'});
  const signupCookie=approvedLogin.headers.get('set-cookie').split(';')[0];
  const signupRequest=new Request(origin,{headers:{cookie:signupCookie}});
  assert.equal((await publicSession(signupRequest)).id,accountId);
  await db.query("update user_accounts set terms_version='2026-11-06' where id=$1",[accountId]);
  await assert.rejects(publicSession(signupRequest),error=>error.status===428);
  const staleAcceptance=await publicPost('terms/accept',{acceptTerms:true,termsVersion:'2026-11-06'},{cookie:signupCookie});
  assert.equal(staleAcceptance.status,409);
  assert.equal((await staleAcceptance.json()).code,'terms_version_changed');
  await assert.rejects(publicSession(signupRequest),error=>error.status===428);
  const accepted=await publicPost('terms/accept',{acceptTerms:true,termsVersion:legalVersion.version},{cookie:signupCookie});
  assert.equal(accepted.status,200);
  assert.equal((await publicSession(signupRequest)).terms_version,legalVersion.version);
  assert.equal((await publicPost('logout',{}, {cookie:signupCookie})).status,204);
  await assert.rejects(publicSession(signupRequest),error=>error.status===401);
});
