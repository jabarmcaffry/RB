import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {handlePublicSocial} from './public-social.mjs';
import {readProfilePhoto} from './public-media-read.mjs';

test('profile photos retain the approved image during review and follow visibility rules',async t=>{
  const db=await PGlite.create();
  t.after(()=>db.close());
  const migrations=new URL('./migrations/',import.meta.url);
  for(const name of (await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort())
    await db.exec(await readFile(new URL(name,migrations),'utf8'));
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;

  const owner=randomUUID(),visitor=randomUUID(),initial=randomUUID(),pending=randomUUID(),foreign=randomUUID();
  for(const [id,name] of [[owner,'owner'],[visitor,'visitor']])
    await sql`insert into user_accounts(id,username,display_name,email,email_verified_at,status) values (${id},${name},${name},${name+'@example.test'},now(),'active')`;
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
});
