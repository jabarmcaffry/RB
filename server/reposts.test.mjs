import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createPublicPost,listPublicPosts} from './public-posts.mjs';

test('post and nested-reply reposts publish, retain attribution, moderate comments, and enforce source visibility',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  const directory=new URL('./migrations/',import.meta.url);
  for(const name of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort())await db.exec(await readFile(new URL(name,directory),'utf8'));
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  const viewer=randomUUID(),author=randomUUID(),helper=randomUUID(),parent=randomUUID(),root=randomUUID(),reply=randomUUID();
  for(const [id,name] of [[viewer,'reader'],[author,'author'],[helper,'helper']])await sql`insert into user_accounts(beta_access,id,username,display_name,email,email_verified_at,status) values ('approved',${id},${name},${name},${name+'@example.test'},now(),'active')`;
  await sql`insert into public_posts(id,account_id,body,publication_state,published_at) values (${parent},${author},'A useful question','published',now())`;
  await sql`insert into public_replies(id,post_id,account_id,body,publication_state,published_at) values (${root},${parent},${author},'First reply','published',now())`;
  await sql`insert into public_replies(id,post_id,parent_id,account_id,body,publication_state,published_at) values (${reply},${parent},${root},${helper},'Orchid drainage advice','published',now())`;
  const notices=[],moderated=[];
  const dependencies={sql,session:async()=>({id:viewer,display_name:'Reader'}),rateLimit:async()=>{},notify:async(...args)=>notices.push(args),moderate:async text=>{moderated.push(text);return {provider:'openai',model:'test',flagged:text==='flagged',scores:{},categories:{}};}};
  const create=async body=>createPublicPost(new Request('https://rebur.test/api/posts',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),dependencies);
  const get=async params=>(await listPublicPosts(new Request('https://rebur.test/api/posts?'+params),dependencies)).json();
  const postRepost=await create({quotedPost:parent});assert.equal(postRepost.status,201);
  const bareResponse=await create({quotedReply:reply});assert.equal(bareResponse.status,201);
  const bare=(await bareResponse.json()).post.id;
  assert.equal(moderated.length,0,'approved source needs no new text check without commentary');
  const loaded=(await get('post='+bare)).posts[0];
  assert.equal(loaded.quoted_reply,reply);assert.equal(loaded.quoted_reply_data.author,helper);assert.equal(loaded.quoted_reply_data.post,parent);
  assert.equal(loaded.quoted_reply_data.text,'Orchid drainage advice');
  assert.ok((await get('q=orchid')).posts.some(post=>post.id===bare),'quoted reply is searchable');
  assert.equal(notices.at(-1)[1],helper);assert.equal(notices.at(-1)[3],parent,'notification links to the source conversation');
  const commentResponse=await create({quotedReply:reply,text:'Helpful explanation'});assert.equal(commentResponse.status,201);
  assert.deepEqual(moderated,['Helpful explanation']);
  const source=(await get('post='+parent)).posts[0].replies.find(item=>item.id===reply);
  assert.equal(source.repostCount,2);assert.ok(source.viewerRepostId);
  const flagged=await create({quotedReply:reply,text:'flagged'});assert.equal(flagged.status,202);
  const flaggedId=(await flagged.json()).post.id;
  assert.equal((await get('post='+flaggedId)).posts.length,0);
  const review=await sql`select status,outcome from moderation_cases where target_id=${flaggedId}`;
  assert.equal(review[0].status,'pending');assert.equal(review[0].outcome,null);
  await assert.rejects(create({quotedReply:reply,quotedPost:parent}),error=>error.status===400);
  await assert.rejects(create({quotedReply:'invalid'}),error=>error.status===400);

  const unavailable=async()=>{
    await assert.rejects(create({quotedReply:reply}),error=>error.status===404);
    assert.deepEqual((await get('post='+bare)).posts,[],'existing repost must also disappear');
  };
  await sql`update public_replies set publication_state='held' where id=${reply}`;await unavailable();
  await sql`update public_replies set publication_state='published',body='Updated orchid advice' where id=${reply}`;
  assert.equal((await get('post='+bare)).posts[0].quoted_reply_data.text,'Updated orchid advice');
  await sql`update public_posts set publication_state='held' where id=${parent}`;await unavailable();
  await sql`update public_posts set publication_state='published',audience='followers' where id=${parent}`;await unavailable();
  await sql`update public_posts set audience='everyone' where id=${parent}`;
  for(const account of [author,helper]){
    await sql`update public_profiles set private_account=true where account_id=${account}`;await unavailable();
    await sql`update public_profiles set private_account=false where account_id=${account}`;
    await sql`update user_accounts set status='suspended' where id=${account}`;await unavailable();
    await sql`update user_accounts set status='active',email_verified_at=null where id=${account}`;await unavailable();
    await sql`update user_accounts set email_verified_at=now() where id=${account}`;
    for(const [blocker,blocked] of [[viewer,account],[account,viewer]]){
      await sql`insert into public_blocks(blocker_id,blocked_id) values (${blocker},${blocked})`;await unavailable();
      await sql`delete from public_blocks where blocker_id=${blocker} and blocked_id=${blocked}`;
    }
  }
  await sql`delete from public_replies where id=${reply}`;
  assert.equal((await sql`select id from public_posts where quoted_reply_id=${reply}`).length,0,'source removal cascades to its reposts');
});
