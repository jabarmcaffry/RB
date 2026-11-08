import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createPublicPost} from './public-posts.mjs';
import {handlePublicContent} from './public-content.mjs';
import {handlePublicSocial} from './public-social.mjs';

test('retrying lost post, reply, and repost responses reuses one submission and one moderation case',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());const directory=new URL('./migrations/',import.meta.url);
  for(const name of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort())await db.exec(await readFile(new URL(name,directory),'utf8'));
  const sql=async(strings,...values)=>(await db.query(strings.reduce((q,part,index)=>q+(index?'$'+index:'')+part,''),values)).rows;
  const actor=randomUUID(),other=randomUUID();
  for(const [id,name] of [[actor,'actor'],[other,'other']])await sql`insert into user_accounts(beta_access,id,username,display_name,email,email_verified_at,status) values ('approved',${id},${name},${name},${name+'@example.test'},now(),'active')`;
  let checks=0,notifications=0;
  const deps={sql,session:async()=>({id:actor,username:'actor',display_name:'Actor'}),rateLimit:async()=>{},moderate:async text=>{checks++;return {model:'test',flagged:text==='held',scores:{},categories:{}};},notify:async()=>{notifications++;throw Error('Push unavailable');}};
  const request=(path,body)=>new Request('https://rebur.test'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const post=body=>createPublicPost(request('/api/posts',body),deps);
  const id=randomUUID(),body={id,text:'A new post'};
  assert.equal((await post(body)).status,201);assert.equal((await post(body)).status,200);assert.equal(checks,1);
  assert.equal((await sql`select count(*)::int n from moderation_cases where target_id=${id}`)[0].n,1);
  await assert.rejects(post({...body,text:'Changed payload'}),error=>error.status===409);
  await assert.rejects(createPublicPost(request('/api/posts',body),{...deps,session:async()=>({id:other})}),error=>error.status===409);
  const held={id:randomUUID(),text:'held'};assert.equal((await post(held)).status,202);assert.equal((await post(held)).status,202);assert.equal(checks,2);
  const reply={id:randomUUID(),postId:id,text:'A reply'};
  const createReply=body=>handlePublicContent(request('/api/replies',body),new URL('https://rebur.test/api/replies'),deps);
  assert.equal((await createReply(reply)).status,201);assert.equal((await createReply(reply)).status,200);assert.equal(checks,3);
  assert.equal((await sql`select count(*)::int n from moderation_cases where target_id=${reply.id}`)[0].n,1);
  await assert.rejects(createReply({...reply,text:'Different reply'}),error=>error.status===409);
  const repost={id:randomUUID(),quotedReply:reply.id};
  assert.equal((await post(repost)).status,201,'notification failure must not fail a committed repost');assert.equal((await post(repost)).status,200);assert.equal(notifications,1);assert.equal(checks,3);
  const withComment={id:randomUUID(),quotedPost:id,text:'My comment'};assert.equal((await post(withComment)).status,201);assert.equal((await post(withComment)).status,200);assert.equal(checks,4);
  // Media already linked to a submitted post must be accepted by its receipt,
  // rather than rejected as an upload that belongs to an existing post.
  const media=randomUUID(),mediaPost=randomUUID();
  await sql`insert into media_assets(id,account_id,quarantine_key,content_type,state) values (${media},${actor},${media},'image/jpeg','held')`;
  await sql`insert into public_posts(id,account_id,body,content_blocks,publication_state) values (${mediaPost},${actor},'',${JSON.stringify([{type:'media',position:0}])}::jsonb,'held')`;
  await sql`insert into public_post_media(post_id,media_id,position,display_name) values (${mediaPost},${media},0,'photo.jpg')`;
  assert.equal((await post({id:mediaPost,attachments:[{id:media,name:'photo.jpg',kind:'image',position:0}],contentBlocks:[{type:'media',position:0}]})).status,202);
  // Both parties need their own pending follow request state on refresh.
  await sql`insert into public_follow_requests(requester_id,recipient_id) values (${actor},${other})`;
  const response=await handlePublicSocial(new Request('https://rebur.test/api/social'),new URL('https://rebur.test/api/social'),deps);
  assert.equal((await response.json()).requests[0].recipient,other);
});
