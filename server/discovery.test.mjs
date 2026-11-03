import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {listPublicPosts} from './public-posts.mjs';
import {discoveryOptions,discoveryPage} from './discovery.mjs';

test('discovery input validates query, post, page size, and scoped microsecond cursors',()=>{
  const options=discoveryOptions(new URL('https://rebur.test/api/posts?q=garden&limit=2'));
  const row={id:randomUUID(),cursor_at:'2026-01-01T00:00:00.123456Z',search_rank:0.1,text:'garden'};
  const page=discoveryPage([row,{...row,id:randomUUID()},{...row,id:randomUUID()}],options);
  assert.ok(page.nextCursor);
  assert.equal(page.posts.length,2);
  assert.equal(discoveryOptions(new URL(`https://rebur.test/api/posts?q=garden&cursor=${page.nextCursor}`)).cursor.at,row.cursor_at);
  assert.throws(()=>discoveryOptions(new URL(`https://rebur.test/api/posts?q=other&cursor=${page.nextCursor}`)),/page link/);
  for(const query of ['limit=NaN','limit=-1','post=wrong','cursor=bad','q='+('a'.repeat(201))])assert.throws(()=>discoveryOptions(new URL('https://rebur.test/api/posts?'+query)));
});

test('real PostgreSQL search covers old posts and replies, respects visibility, and paginates safely',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  const directory=new URL('./migrations/',import.meta.url);
  for(const name of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort())await db.exec(await readFile(new URL(name,directory),'utf8'));
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  const accounts={reader:randomUUID(),author:randomUUID(),private:randomUUID(),blocked:randomUUID(),helper:randomUUID(),suspended:randomUUID()};
  for(const [name,id] of Object.entries(accounts))await sql`insert into user_accounts(id,username,display_name,email,email_verified_at,status) values (${id},${name},${name},${name+'@example.test'},now(),${name==='suspended'?'suspended':'active'})`;
  await sql`update public_profiles set private_account=true where account_id=${accounts.private}`;
  await sql`insert into public_blocks(blocker_id,blocked_id) values (${accounts.reader},${accounts.blocked})`;
  const post=async(author,text,options={})=>{
    const id=randomUUID();
    await sql`insert into public_posts(id,account_id,body,audience,publication_state,published_at,created_at) values (${id},${accounts[author]},${text},${options.audience||'everyone'},${options.state||'published'},${options.at||'2026-01-01T00:00:00.123456Z'}::timestamptz,${options.at||'2026-01-01T00:00:00.123456Z'}::timestamptz)`;
    return id;
  };
  const reply=async(postId,author,text,state='published')=>sql`insert into public_replies(post_id,account_id,body,publication_state,published_at) values (${postId},${accounts[author]},${text},${state},now())`;
  const old=await post('author','Orchid drainage advice',{at:'2025-01-01T00:00:00.000001Z'});
  const parent=await post('author','A question about houseplants');
  await reply(parent,'helper','Orchid drainage advice');
  const privatePost=await post('private','Orchid drainage advice');
  await post('blocked','Orchid drainage advice');
  await post('suspended','Orchid drainage advice');
  await post('author','Orchid drainage advice',{state:'held'});
  await post('author','Orchid drainage advice',{audience:'followers'});
  const blockedReplyParent=await post('author','A different question');
  await reply(blockedReplyParent,'blocked','Hiddenword orchid');
  await reply(blockedReplyParent,'helper','Heldword orchid','held');
  await reply(blockedReplyParent,'suspended','Suspendedword orchid');
  for(let i=0;i<105;i++)await post('author',`Recent ordinary update ${i}`,{at:'2026-02-01T00:00:00.999999Z'});
  const get=async(params='',viewer=accounts.reader)=>{
    const response=await listPublicPosts(new Request('https://rebur.test/api/posts?'+params),{sql,session:async()=>viewer?{id:viewer}:null});
    return response.json();
  };
  const found=await get('q=orchid%20drainage');
  assert.deepEqual(new Set(found.posts.map(post=>post.id)),new Set([old,parent]));
  assert.equal(found.posts.find(post=>post.id===parent).replies[0].text,'Orchid drainage advice');
  for(const term of ['Hiddenword','Heldword','Suspendedword'])assert.deepEqual((await get('q='+term)).posts,[]);
  assert.deepEqual((await get('post='+privatePost)).posts,[]);
  assert.equal((await get('post='+old)).posts[0].id,old);
  assert.deepEqual((await get('feed=following')).posts,[]);
  await sql`insert into public_follows(requester_id,recipient_id) values (${accounts.reader},${accounts.private})`;
  const followed=await get('feed=following');
  assert.deepEqual(followed.posts.map(post=>post.id),[privatePost]);
  assert.equal(followed.posts[0].private_account,true);
  assert.deepEqual((await get('feed=following',null)).posts,[]);
  await sql`insert into public_post_likes(post_id,account_id) values (${old},${accounts.author}),(${old},${accounts.private})`;
  const endorsed=(await get('post='+old)).posts[0];
  assert.equal(endorsed.like_count,2);
  assert.equal(endorsed.ranking_like_count,1);
  assert.equal(endorsed.followed_endorsed,true);
  const ids=[];let cursor=null;
  do{
    const page=await get('limit=17'+(cursor?'&cursor='+cursor:''));
    ids.push(...page.posts.map(post=>post.id));cursor=page.nextCursor;
    assert.ok(ids.length<200,'pagination terminates');
  }while(cursor);
  assert.equal(ids.length,new Set(ids).size);
  assert.ok(ids.includes(old));
  assert.equal(ids.length,109);
});
