import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {applyTestMigrations} from '../../test-support/migrations.mjs';
import {profileIndexingDirective,postIndexingDirective} from './indexing.mjs';
import {handlePublicSitemap} from './sitemaps.mjs';

function sqlTag(database){
  return async(strings,...values)=>{
    const query=strings.reduce((text,part,index)=>text+(index?'$'+index:'')+part,'');
    return (await database.query(query,values)).rows;
  };
}

test('sitemap index separates homepage, profile, and post shards and respects publication and crawl settings',async t=>{
  const database=await PGlite.create();t.after(()=>database.close());
  await applyTestMigrations(database);
  const sql=sqlTag(database),accounts={};
  for(const username of ['maya','noah','zoe','private','optout','suspended','unverified']){
    const id=randomUUID();accounts[username]=id;
    await sql`insert into user_accounts(beta_access,id,username,display_name,email,email_verified_at,status)
      values ('approved',${id},${username},${username},${username+'@example.test'},${username==='unverified'?null:new Date()},${username==='suspended'?'suspended':'active'})`;
  }
  await sql`update public_profiles set private_account=true where account_id=${accounts.private}`;
  await sql`update public_profiles set allow_crawling=false where account_id=${accounts.optout}`;
  await sql`insert into admin_principals(subject,email) values ('sitemap-test-admin','sitemap-admin@example.test')`;
  const post=async(author,shortId,{audience='everyone',state='published',searchOnly=false}={})=>{
    await sql`insert into public_posts(account_id,short_id,body,audience,publication_state,published_at,search_only,public_interest_reason,public_interest_approved_by,public_interest_approved_at)
      values (${accounts[author]},${shortId},'Sitemap fixture content',${audience},${state},${state==='published'?new Date():null},${searchOnly},${searchOnly?'Approved sitemap fixture exception':null},${searchOnly?'sitemap-test-admin':null},${searchOnly?new Date():null})`;
  };
  await post('maya','Ab12345678');
  await post('noah','Cd23456789');
  await post('maya','Ef34567890',{searchOnly:true});
  await post('maya','Gh45678901',{audience:'followers'});
  await post('private','Ij56789012');
  await post('optout','Kl67890123');
  await post('suspended','Mn78901234');
  await post('unverified','Op89012345');
  await post('zoe','Qr90123456',{state:'held'});

  assert.equal(await profileIndexingDirective('/@maya',sql),null);
  assert.equal(await profileIndexingDirective('/@private',sql),'noindex, nofollow, noimageindex');
  assert.equal(await profileIndexingDirective('/@optout',sql),'noindex, nofollow, noimageindex');
  assert.equal(await postIndexingDirective('/@maya/p/Ab12345678',sql),null);
  for(const shortId of ['Ef34567890','Gh45678901','Ij56789012','Kl67890123','Mn78901234','Op89012345','Qr90123456']){
    assert.equal(await postIndexingDirective(`/@maya/p/${shortId}`,sql),'noindex, nofollow, noimageindex',shortId);
  }

  const origin='https://www.rebur.test';
  const indexResponse=await handlePublicSitemap(new Request(`${origin}/sitemaps.xml`),{origin,sql,pageSize:2});
  assert.equal(indexResponse.status,200);
  assert.equal(indexResponse.headers.get('content-type'),'application/xml; charset=utf-8');
  const index=await indexResponse.text();
  assert.equal((index.match(/<sitemap>/g)||[]).length,4);
  assert.match(index,/<loc>https:\/\/www\.rebur\.test\/sitemaps\/pages\.xml<\/loc>/);
  assert.match(index,/<loc>https:\/\/www\.rebur\.test\/sitemaps\/profiles\/1\.xml<\/loc>/);
  assert.match(index,/<loc>https:\/\/www\.rebur\.test\/sitemaps\/profiles\/2\.xml<\/loc>/);
  assert.match(index,/<loc>https:\/\/www\.rebur\.test\/sitemaps\/posts\/1\.xml<\/loc>/);
  assert.doesNotMatch(index,/\/(?:terms|privacy|guidelines)(?:<\/loc>|\/)/);

  const profilesPage1=await (await handlePublicSitemap(new Request(`${origin}/sitemaps/profiles/1.xml`),{origin,sql,pageSize:2})).text();
  const profilesPage2=await (await handlePublicSitemap(new Request(`${origin}/sitemaps/profiles/2.xml`),{origin,sql,pageSize:2})).text();
  assert.match(profilesPage1,/<loc>https:\/\/www\.rebur\.test\/@maya<\/loc>/);
  assert.match(profilesPage1,/<loc>https:\/\/www\.rebur\.test\/@noah<\/loc>/);
  assert.match(profilesPage2,/<loc>https:\/\/www\.rebur\.test\/@zoe<\/loc>/);
  assert.doesNotMatch(profilesPage1+profilesPage2,/private|optout|suspended|unverified/);
  assert.equal((profilesPage1.match(/<url>/g)||[]).length,2);
  assert.equal((profilesPage2.match(/<url>/g)||[]).length,1);

  const postsResponse=await handlePublicSitemap(new Request(`${origin}/sitemaps/posts/1.xml`),{origin,sql,pageSize:2});
  const postsPage=await postsResponse.text();
  assert.equal(postsResponse.status,200);
  assert.match(postsPage,/<loc>https:\/\/www\.rebur\.test\/@maya\/p\/Ab12345678<\/loc>/);
  assert.match(postsPage,/<loc>https:\/\/www\.rebur\.test\/@noah\/p\/Cd23456789<\/loc>/);
  assert.equal((postsPage.match(/<url>/g)||[]).length,2);
  assert.doesNotMatch(postsPage,/Ef34567890|Gh45678901|Ij56789012|Kl67890123|Mn78901234|Op89012345|Qr90123456/);

  const pages=await (await handlePublicSitemap(new Request(`${origin}/sitemaps/pages.xml`),{origin})).text();
  assert.match(pages,/<loc>https:\/\/www\.rebur\.test\/<\/loc>/);
  assert.equal((pages.match(/<url>/g)||[]).length,1);
  const head=await handlePublicSitemap(new Request(`${origin}/sitemaps.xml`,{method:'HEAD'}),{origin,sql,pageSize:2});
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
  const robots=await readFile(new URL('../../../public/robots.txt',import.meta.url),'utf8');
  assert.match(robots,/^Sitemap: https:\/\/www\.rebur\.net\/sitemaps\.xml$/m);
});
