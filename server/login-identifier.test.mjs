import test from 'node:test';
import legalVersion from '../src/legal-version.json' with {type:'json'};
import assert from 'node:assert/strict';
import {randomUUID,scryptSync} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {neonConfig} from '@neondatabase/serverless';
import {handlePublicAuth} from './public-auth.mjs';
import {handlePublicSocial} from './public-social.mjs';

test('username and email share password checks and account limits, and codes still go to the verified email',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  const directory=new URL('./migrations/',import.meta.url);
  for(const name of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort())await db.exec(await readFile(new URL(name,directory),'utf8'));
  const vars={PUBLIC_APP_ORIGIN:'https://rebur.test',DATABASE_URL:'postgres://test:test@login.test/rebur',EMAIL_FROM:'Rebur <no-reply@rebur.test>',RESEND_API_KEY:'unused-test-key',EMAIL_CODE_SECRET:'test-only-code-signing-key-with-enough-entropy-length'};
  const before=Object.fromEntries(Object.keys(vars).map(key=>[key,process.env[key]])),originalFetch=neonConfig.fetchFunction;
  Object.assign(process.env,vars);t.after(()=>{neonConfig.fetchFunction=originalFetch;for(const [key,value] of Object.entries(before)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  neonConfig.fetchFunction=async(_url,{body})=>{const {query,params}=JSON.parse(body),{rows,fields}=await db.query(query,params,{rowMode:'array',serializers:{16:String,17:String},parsers:{17:String,1009:String,1184:String}});return Response.json({fields,rows:rows.map(row=>row.map(value=>value===null?null:String(value)))});};
  const id=randomUUID(),password='private test password',salt=Buffer.alloc(16),derived=scryptSync(password,salt,64,{N:65536,r:8,p:1,maxmem:128*1024*1024});
  await db.query("insert into user_accounts(beta_access,id,username,email,password_hash,email_verified_at,terms_accepted_at,terms_version) values ('approved',$1,'tester','private@rebur.test',$2,now(),now(),$3)",[id,`scrypt$65536$8$1$${salt.toString('hex')}$${derived.toString('hex')}`,legalVersion.version]);
  const sent=[];t.mock.method(globalThis,'fetch',async(_url,{body})=>{sent.push(JSON.parse(body));return Response.json({id:'test-email'});});
  const call=(path,data)=>{const url=new URL('/api/auth/'+path,'https://rebur.test');return handlePublicAuth(new Request(url,{method:'POST',headers:{origin:url.origin,'content-type':'application/json'},body:JSON.stringify(data)}),url);};
  for(const identifier of [' Tester ','@TESTER','PRIVATE@REBUR.TEST']){
    const response=await call('login',{identifier,password});assert.equal(response.status,200);assert.ok(response.headers.get('set-cookie'));
  }
  const wrong=await call('login',{identifier:'tester',password:'wrong'}),unknown=await call('login',{identifier:'unknown',password:'wrong'});
  assert.equal(wrong.status,401);assert.deepEqual(await wrong.json(),await unknown.json(),'errors must not disclose whether an identifier exists');
  await db.query('update user_accounts set two_step_enabled=true where id=$1',[id]);
  const challenge=await call('login',{identifier:'@tester',password}),payload=await challenge.json();
  assert.equal(challenge.status,202);assert.equal(challenge.headers.has('set-cookie'),false);assert.equal(payload.twoStepRequired,true);assert.equal(payload.emailHint,'p***@rebur.test');assert.deepEqual(sent.at(-1).to,['private@rebur.test']);
  assert.equal((await call('password/forgot',{identifier:'tester'})).status,202);assert.deepEqual(sent.at(-1).to,['private@rebur.test']);
  await db.query('delete from auth_rate_limits');
  for(let i=0;i<10;i++)assert.equal((await call('login',{identifier:i%2?'tester':'private@rebur.test',password:'wrong'})).status,401);
  await assert.rejects(call('login',{identifier:'@tester',password:'wrong'}),error=>error.status===429,'switching username and email cannot bypass the account-wide password limit');

  await t.test('a signed-in profile rename persists and the new username works at sign-in',async()=>{
    await db.query('delete from auth_rate_limits');
    await db.query('update user_accounts set two_step_enabled=false where id=$1',[id]);
    const beforeRename=await call('login',{identifier:'tester',password});
    const cookie=beforeRename.headers.get('set-cookie').split(';')[0];
    const profileUrl=new URL('/api/profile','https://rebur.test');
    const saved=await handlePublicSocial(new Request(profileUrl,{
      method:'PATCH',headers:{origin:profileUrl.origin,cookie,'content-type':'application/json'},
      body:JSON.stringify({firstName:'Mary Jane',lastName:'De León',username:'New_Tester'}),
    }),profileUrl);
    assert.equal(saved.status,200);
    assert.equal((await saved.json()).profile.username,'new_tester');
    const sessionUrl=new URL('/api/auth/session','https://rebur.test');
    const session=await handlePublicAuth(new Request(sessionUrl,{headers:{cookie}}),sessionUrl);
    assert.equal((await session.json()).user.username,'new_tester');
    for(const identifier of ['@NEW_TESTER','private@rebur.test']){
      const login=await call('login',{identifier,password});
      assert.equal(login.status,200);
      const {user}=await login.json();
      assert.equal(user.id,id);
      assert.equal(user.name,'Mary Jane De León');
      assert.equal(user.firstName,'Mary Jane');
      assert.equal(user.lastName,'De León');
    }
    assert.equal((await call('login',{identifier:'tester',password})).status,401);

    const edit=details=>handlePublicSocial(new Request(profileUrl,{
      method:'PATCH',headers:{origin:profileUrl.origin,cookie,'content-type':'application/json'},body:JSON.stringify(details),
    }),profileUrl);
    const [changed]=await db.query('select username_changed_at from user_accounts where id=$1',[id]).then(result=>result.rows);
    const cooldown=await edit({username:'too_soon',bio:'Should not be saved'});
    assert.equal(cooldown.status,409);
    assert.equal((await cooldown.json()).code,'username_cooldown');
    assert.equal((await db.query('select bio from public_profiles where account_id=$1',[id])).rows[0].bio,'');
    assert.equal((await edit({username:'NEW_TESTER',bio:'A new bio'})).status,200,'keeping the same username permits other profile edits');
    assert.equal(new Date((await db.query('select username_changed_at from user_accounts where id=$1',[id])).rows[0].username_changed_at).getTime(),new Date(changed.username_changed_at).getTime());
    await db.query("update user_accounts set username_changed_at=now()-interval '14 days' where id=$1",[id]);
    const renames=await Promise.all([edit({username:'next_tester'}),edit({username:'other_tester'})]);
    assert.deepEqual(renames.map(response=>response.status).sort(),[200,409],'only one concurrent rename succeeds after 14 days');
  });
});
