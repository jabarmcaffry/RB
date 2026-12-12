import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {applyTestMigrations} from '../../test-support/migrations.mjs';
import {handlePublicSocial} from '../../http/public-api/social.mjs';
import {readProfilePhoto} from '../../http/public-api/media-read.mjs';

test('profile photos retain the approved image during review and follow visibility rules',async t=>{
  const db=await PGlite.create();
  t.after(()=>db.close());
  await applyTestMigrations(db);
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;

  const owner=randomUUID(),visitor=randomUUID(),initial=randomUUID(),pending=randomUUID(),foreign=randomUUID();
  for(const [id,name] of [[owner,'owner'],[visitor,'visitor']])
    await sql`insert into user_accounts(beta_access,id,username,display_name,email,email_verified_at,status) values ('approved',${id},${name},${name},${name+'@example.test'},now(),'active')`;
  await sql`update user_accounts set profile_verified_at=now() where id=${owner}`;
  assert.equal((await sql`select allow_crawling from public_profiles where account_id=${owner}`)[0].allow_crawling,true,'new profiles allow search indexing by default');
  const legacyOwner=randomUUID();
  await sql`insert into user_accounts(beta_access,id,username,display_name,email,email_verified_at,status) values ('approved',${legacyOwner},'legacy_owner','Legacy Owner','legacy@example.test',now(),'active')`;
  await sql`update public_profiles set allow_crawling=false where account_id=${legacyOwner}`;
  await db.exec(await readFile(new URL('../../migrations/039_public_indexing_default.sql',import.meta.url),'utf8'));
  assert.equal((await sql`select allow_crawling from public_profiles where account_id=${legacyOwner}`)[0].allow_crawling,true,'previous default-off profiles adopt the opt-out default');
  for(const [id,account,state,key] of [[initial,owner,'published','initial.webp'],[pending,owner,'held',null],[foreign,visitor,'published','foreign.webp']])
    await sql`insert into media_assets(id,account_id,quarantine_key,content_type,byte_size,state,purpose,approved_key) values (${id},${account},${id},'image/webp',1000,${state},'profile_photo',${key})`;

  const update=body=>{
    const url=new URL('https://rebur.test/api/profile');
    return handlePublicSocial(new Request(url,{method:'PATCH',body:JSON.stringify(body)}),url,{
      sql,session:async()=>({id:owner,display_name:'owner',bio:'Original bio'}),rateLimit:async()=>{}
    });
  };
  const read=(id,viewer)=>readProfilePhoto(new Request('https://rebur.test/api/profile-photos/'+id),id,{
    sql,session:async()=>viewer?{id:viewer}:null,sign:async key=>'https://media.example.test/'+key
  });
  const followers=async viewer=>{
    const url=new URL('https://rebur.test/api/profiles/owner/followers');
    return handlePublicSocial(new Request(url),url,{sql,session:async()=>viewer?{id:viewer}:null});
  };

  await assert.rejects(update({name:'Wrong owner',avatarId:foreign}),error=>error.status===409);
  assert.equal((await sql`select display_name from user_accounts where id=${owner}`)[0].display_name,'owner');
  let profile=(await (await update({avatarId:initial})).json()).profile;
  assert.equal(profile.avatarId,initial);
  assert.equal(profile.verified,true);
  profile=(await (await update({avatarId:pending})).json()).profile;
  assert.equal(profile.avatarId,initial);
  assert.equal(profile.avatarReview,'pending');
  assert.equal((await read(pending)).status,404);
  assert.equal((await read(initial)).status,302);
  profile=(await (await update({bio:'Updated bio'})).json()).profile;
  assert.equal(profile.avatarReview,'pending');

  await sql`update public_profiles set private_account=true where account_id=${owner}`;
  assert.equal((await read(initial,visitor)).status,404);
  assert.equal((await followers(visitor)).status,404);
  await sql`insert into public_follows(requester_id,recipient_id) values (${visitor},${owner})`;
  assert.equal((await read(initial,visitor)).status,302);
  assert.deepEqual((await (await followers(visitor)).json()).people.map(person=>person.id),[visitor]);
  const followingUrl=new URL('https://rebur.test/api/profiles/visitor/following');
  const following=await handlePublicSocial(new Request(followingUrl),followingUrl,{sql,session:async()=>({id:visitor})});
  assert.equal((await following.json()).people[0].verified,true,'connection payloads include the followed profile verification state');
  await sql`insert into public_blocks(blocker_id,blocked_id) values (${owner},${visitor})`;
  assert.equal((await read(initial,visitor)).status,404);
  assert.equal((await followers(visitor)).status,404);
  assert.deepEqual((await (await followers(owner)).json()).people,[]);

  await sql`update media_assets set state='published',approved_key='pending.webp' where id=${pending}`;
  assert.equal((await read(initial,owner)).status,404);
  assert.equal((await read(pending,owner)).headers.get('location'),'https://media.example.test/pending.webp');
  profile=(await (await update({avatarId:null})).json()).profile;
  assert.equal(profile.avatarId,null);
  assert.equal((await read(pending,owner)).status,404);

  await t.test('profile names and username save together and preserve existing profile settings',async()=>{
    await assert.rejects(update({firstName:'New',username:'VISITOR'}),error=>error.status===409&&error.code==='username_unavailable');
    await sql`insert into user_accounts(username,email,beta_access) values ('Reserved_Name','reserved@example.test','pending')`;
    await assert.rejects(update({username:'reserved_name'}),error=>error.status===409&&error.code==='username_unavailable');
    const [unchanged]=await sql`select display_name,username from user_accounts where id=${owner}`;
    assert.deepEqual(unchanged,{display_name:'owner',username:'owner'});
    await assert.rejects(update({username:'invalid handle'}),error=>error.status===400);
    await assert.rejects(update({firstName:'  ',lastName:'Only'}),error=>error.status===400);
    const renamed=(await (await update({firstName:'Mary Jane',lastName:'De León',username:'Mary_Jane'})).json()).profile;
    assert.equal(renamed.username,'mary_jane');
    assert.equal(renamed.name,'Mary Jane De León');
    assert.equal(renamed.firstName,'Mary Jane');
    assert.equal(renamed.lastName,'De León');
    assert.equal(renamed.bio,'Updated bio');
    assert.equal(renamed.privateAccount,true);
    await update({allowCrawling:false});
    const url=new URL('https://rebur.test/api/profiles/mary_jane');
    const get=viewer=>handlePublicSocial(new Request(url),url,{sql,session:async()=>({id:viewer})}).then(response=>response.json());
    assert.equal((await get(owner)).profile.allowCrawling,false,'an explicit opt-out is retained');
    assert.equal((await get(owner)).profile.verified,true);
    assert.equal((await get(owner)).profile.firstName,'Mary Jane');
    assert.equal((await get(owner)).profile.lastName,'De León');
    assert.equal((await get(visitor)).profile.firstName,undefined);
    const searchUrl=new URL('https://rebur.test/api/profiles?q=mary');
    const search=await handlePublicSocial(new Request(searchUrl),searchUrl,{sql,session:async()=>null});
    assert.equal((await search.json()).profiles[0].verified,true,'profile search payloads include verification');
    const single=(await (await update({firstName:'Mary Jane',lastName:''})).json()).profile;
    assert.equal(single.lastName,'');
    assert.equal(single.name,'Mary Jane');
    assert.equal(single.username,'mary_jane');

    const bio='b'.repeat(256);
    assert.equal((await (await update({bio})).json()).profile.bio,bio);
    await assert.rejects(update({bio:bio+'b'}),error=>error.status===400);
    assert.equal((await get(owner)).profile.bio,bio);
  });
});
