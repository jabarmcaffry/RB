import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {buildPublicSitemap,handlePublicSitemap} from './sitemaps.mjs';

test('public sitemap contains only crawlable public profiles and posts',async t=>{
  const db=await PGlite.create();
  t.after(()=>db.close());
  const migrations=new URL('./migrations/',import.meta.url);
  for(const name of (await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort()){
    await db.exec(await readFile(new URL(name,migrations),'utf8'));
  }
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  const account=async(username)=>{
    const id=randomUUID();
    await sql`insert into user_accounts(id,username,display_name,email,email_verified_at,status,beta_access) values (${id},${username},${username},${username+'@example.test'},now(),'active','approved')`;
    return id;
  };
  const publicId=await account('public_user');
  const privateId=await account('private_user');
  const restrictedId=await account('restricted_user');
  await sql`update public_profiles set private_account=true where account_id=${privateId}`;
  const publicPost=randomUUID(),privatePost=randomUUID(),restrictedPost=randomUUID();
  for(const [id,author] of [[publicPost,publicId],[privatePost,privateId],[restrictedPost,restrictedId]]){
    await sql`insert into public_posts(id,account_id,body,audience,publication_state,published_at) values (${id},${author},'Sitemap entry','everyone','published',now())`;
  }
  await sql`insert into moderation_cases(target_kind,target_id,account_id,source,reason_code,restricted) values ('post',${restrictedPost},${restrictedId},'test','safety_signal',true)`;

  const body=await buildPublicSitemap({sql,origin:'https://www.rebur.test/path'});
  assert.match(body,/<loc>https:\/\/www\.rebur\.test\/<\/loc>/);
  assert.ok(body.includes('<loc>https://www.rebur.test/@public_user</loc>'));
  assert.ok(body.includes(`<loc>https://www.rebur.test/@public_user/p/${publicPost}</loc>`));
  assert.ok(body.includes('<loc>https://www.rebur.test/@restricted_user</loc>'));
  assert.doesNotMatch(body,/private_user/);
  assert.ok(!body.includes(restrictedPost));

  const response=await handlePublicSitemap(new Request('https://www.rebur.test/sitemaps.xml'),{sql,origin:'https://www.rebur.test'});
  assert.equal(response.headers.get('content-type'),'application/xml; charset=utf-8');
  assert.equal(response.status,200);
  const robots=await readFile(new URL('../public/robots.txt',import.meta.url),'utf8');
  assert.match(robots,/^Sitemap: https:\/\/www\.rebur\.net\/sitemaps\.xml$/m);
});
