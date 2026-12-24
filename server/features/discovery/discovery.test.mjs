import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {applyTestMigrations} from '../../test-support/migrations.mjs';
import {randomUUID} from 'node:crypto';
import {createPublicPost,listPublicPosts,updatePublicPost} from '../../http/public-api/posts.mjs';
import {discoveryOptions,discoveryPage} from './discovery.mjs';
import {handlePublicContent} from '../../http/public-api/content.mjs';
import {readPublicMedia,readPublicMediaThumbnail} from '../../http/public-api/media-read.mjs';
import {postIndexingDirective} from '../seo/indexing.mjs';
import {deliverNotification} from '../notifications/delivery.mjs';

test('discovery input validates query, post, page size, and scoped microsecond cursors',()=>{
  const options=discoveryOptions(new URL('https://rebur.test/api/posts?q=garden&limit=2'));
  const row={id:randomUUID(),cursor_at:'2026-01-01T00:00:00.123456Z',search_rank:0.1,text:'garden'};
  const page=discoveryPage([row,{...row,id:randomUUID()},{...row,id:randomUUID()}],options);
  assert.ok(page.nextCursor);
  assert.equal(page.posts.length,2);
  assert.equal(discoveryOptions(new URL(`https://rebur.test/api/posts?q=garden&cursor=${page.nextCursor}`)).cursor.at,row.cursor_at);
  assert.throws(()=>discoveryOptions(new URL(`https://rebur.test/api/posts?q=other&cursor=${page.nextCursor}`)),/page link/);
  assert.throws(()=>discoveryOptions(new URL(`https://rebur.test/api/posts?q=garden&saved=1&cursor=${page.nextCursor}`)),/page link/);
  assert.throws(()=>discoveryOptions(new URL(`https://rebur.test/api/posts?q=garden&liked=1&cursor=${page.nextCursor}`)),/page link/);
  for(const query of ['limit=NaN','limit=-1','post=wrong','cursor=bad','audience=followers','q='+('a'.repeat(201))])assert.throws(()=>discoveryOptions(new URL('https://rebur.test/api/posts?'+query)));
});

test('public text search verifies a Turnstile token before querying posts',async()=>{
  let verified;
  await assert.rejects(listPublicPosts(new Request('https://rebur.test/api/posts?q=orchid',{
    headers:{'cf-turnstile-response':'turnstile-token'},
  }),{
    verifyTurnstile:async(request,token,action)=>{
      verified={host:new URL(request.url).hostname,token,action};
      throw new Error('test completed before database access');
    },
  }),/test completed before database access/);
  assert.deepEqual(verified,{host:'rebur.test',token:'turnstile-token',action:'search'});
});

test('real PostgreSQL search covers old posts and replies, respects visibility, and paginates safely',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  await applyTestMigrations(db);
  const sql=async(strings,...values)=>(await db.query(strings.reduce((query,part,index)=>query+(index?'$'+index:'')+part,''),values)).rows;
  const accounts={reader:randomUUID(),author:randomUUID(),private:randomUUID(),blocked:randomUUID(),helper:randomUUID(),suspended:randomUUID()};
  for(const [name,id] of Object.entries(accounts))await sql`insert into user_accounts(beta_access,id,username,display_name,email,email_verified_at,status) values ('approved',${id},${name},${name},${name+'@example.test'},now(),${name==='suspended'?'suspended':'active'})`;
  await sql`update user_accounts set profile_verified_at=now() where id in (${accounts.author},${accounts.helper})`;
  await sql`update public_profiles set private_account=true where account_id=${accounts.private}`;
  await sql`insert into public_blocks(blocker_id,blocked_id) values (${accounts.reader},${accounts.blocked})`;
  const post=async(author,text,options={})=>{
    const id=randomUUID();
    await sql`insert into public_posts(id,account_id,body,audience,publication_state,published_at,created_at) values (${id},${accounts[author]},${text},${options.audience||'everyone'},${options.state||'published'},${options.at||'2026-01-01T00:00:00.123456Z'}::timestamptz,${options.at||'2026-01-01T00:00:00.123456Z'}::timestamptz)`;
    return id;
  };
  const reply=async(postId,author,text,state='published',parentId=null)=>sql`insert into public_replies(post_id,account_id,body,publication_state,published_at,parent_id) values (${postId},${accounts[author]},${text},${state},now(),${parentId}) returning id`;
  const old=await post('author','Orchid drainage advice',{at:'2025-01-01T00:00:00.000001Z'});
  const parent=await post('author','A question about houseplants');
  const [directReply]=await reply(parent,'helper','Orchid drainage advice');
  const [nestedReply]=await reply(parent,'reader','Aeration','published',directReply.id);
  const privatePost=await post('private','Orchid drainage advice');
  await post('blocked','Orchid drainage advice');
  await post('suspended','Orchid drainage advice');
  await post('author','Orchid drainage advice',{state:'held'});
  const restrictedPost=await post('author','Orchid drainage advice',{audience:'followers'});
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
  assert.equal(found.posts.find(post=>post.id===parent).verified,true);
  assert.equal(found.posts.find(post=>post.id===parent).replies[0].text,'Orchid drainage advice');
  assert.equal(found.posts.find(post=>post.id===parent).replies[0].verified,true);
  assert.deepEqual((await get('q=aeration')).posts,[]);
  assert.ok((await get('post='+parent)).posts[0].replies.some(item=>item.id===nestedReply.id&&item.parent===directReply.id));
  for(const term of ['Hiddenword','Heldword','Suspendedword'])assert.deepEqual((await get('q='+term)).posts,[]);
  await sql`insert into public_account_state(account_id,state) values (${accounts.reader},${JSON.stringify({saves:[old,nestedReply.id,privatePost]})}::jsonb)`;
  const saved=await get('saved=1');
  assert.deepEqual(new Set(saved.posts.map(post=>post.id)),new Set([old,parent]));
  assert.ok(saved.posts.find(post=>post.id===parent).replies.some(item=>item.id===nestedReply.id));
  assert.deepEqual((await get('saved=1',null)).posts,[]);
  assert.deepEqual((await get('saved=1',accounts.helper)).posts,[]);
  assert.deepEqual((await get('post='+privatePost)).posts,[]);
  assert.equal((await get('post='+old)).posts[0].id,old);
  const authorPage=await get('author='+accounts.author+'&limit=2');
  assert.ok(authorPage.nextCursor);
  assert.ok(authorPage.posts.every(post=>post.author===accounts.author));
  assert.deepEqual((await get('author='+accounts.private)).posts,[]);
  assert.deepEqual((await get('author='+accounts.blocked)).posts,[]);
  assert.deepEqual((await get('author='+accounts.author+'&post='+old)).posts.map(post=>post.id),[old]);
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

  const quotePost=await post('reader','A post quoting a verified author',{at:'2026-03-01T00:00:00.000001Z'});
  await sql`update public_posts set quoted_post_id=${old} where id=${quotePost}`;
  const quotePayload=(await get('post='+quotePost,accounts.reader)).posts[0];
  assert.equal(quotePayload.quoted_post_data.verified,true);
  assert.ok(Array.isArray(quotePayload.quoted_post_data.attachments));
  const [quotedReply]=await reply(parent,'helper','A verified reply being quoted');
  const replyQuotePost=await post('reader','A post quoting a verified reply',{at:'2026-03-02T00:00:00.000001Z'});
  await sql`update public_posts set quoted_reply_id=${quotedReply.id} where id=${replyQuotePost}`;
  const replyQuotePayload=(await get('post='+replyQuotePost,accounts.reader)).posts[0];
  assert.equal(replyQuotePayload.quoted_reply_data.verified,true);

  await sql`insert into public_follows(requester_id,recipient_id) values (${accounts.reader},${accounts.author})`;
  const authorQuery='author='+accounts.author;
  assert.deepEqual((await get(authorQuery+'&audience=followers',accounts.author)).posts.map(post=>post.id),[restrictedPost]);
  assert.deepEqual((await get(authorQuery+'&audience=followers')).posts,[]);
  assert.deepEqual((await get(authorQuery+'&post='+restrictedPost)).posts,[]);
  const friendsNotices=()=>sql`select id from public_notifications where recipient_id=${accounts.reader} and target_id=${restrictedPost}`;
  const notifyFriends=()=>deliverNotification(accounts.reader,accounts.author,'post',restrictedPost,'post','Friend update','notifyFollowedPosts',{sql});
  assert.deepEqual((await get('post='+restrictedPost)).posts,[]);
  await notifyFriends();
  assert.deepEqual(await friendsNotices(),[]);
  await sql`insert into public_follows(requester_id,recipient_id) values (${accounts.author},${accounts.reader})`;
  assert.equal((await get('post='+restrictedPost)).posts[0].id,restrictedPost);
  assert.deepEqual((await get(authorQuery+'&post='+restrictedPost)).posts,[]);
  await notifyFriends();
  assert.equal((await friendsNotices()).length,1);
  const publicPage=await get(authorQuery+'&audience=everyone&limit=2',accounts.author);
  assert.ok(publicPage.posts.every(post=>post.audience==='everyone'));
  assert.ok(publicPage.nextCursor);
  await assert.rejects(get(authorQuery+'&audience=followers&cursor='+publicPage.nextCursor,accounts.author),/page link/);

  await sql`insert into public_post_likes(post_id,account_id) values (${old},${accounts.reader}),(${privatePost},${accounts.helper})`;
  await sql`insert into public_reply_likes(reply_id,account_id) values (${directReply.id},${accounts.reader})`;
  const liked=await get('liked=1');
  assert.deepEqual(new Set(liked.posts.map(post=>post.id)),new Set([old,parent]));
  assert.equal(liked.posts.find(post=>post.id===parent).replies.find(reply=>reply.id===directReply.id).likedByViewer,true);
  assert.deepEqual((await get('liked=1',null)).posts,[]);
  assert.deepEqual((await get('liked=1',accounts.helper)).posts,[],'likes cannot expose a post the viewer cannot see');

  await t.test('Friends attachments and posters require mutual follows',async()=>{
    const mediaId=randomUUID();
    await sql`insert into public_follows(requester_id,recipient_id) values (${accounts.helper},${accounts.author})`;
    await sql`insert into media_assets(id,account_id,quarantine_key,content_type,state,purpose,approved_key,poster_key)
      values (${mediaId},${accounts.author},${mediaId},'video/mp4','published','post','friends-video','friends-poster')`;
    await sql`insert into public_post_media(post_id,media_id,position,display_name) values (${restrictedPost},${mediaId},0,'Clip')`;
    for(const [handler,key] of [[readPublicMedia,'friends-video'],[readPublicMediaThumbnail,'friends-poster']]){
      const request=new Request('https://rebur.test/api/media/'+mediaId);
      const read=async storageKey=>{
        assert.equal(storageKey,key);
        return {Body:{transformToWebStream:()=>new Response('test').body}};
      };
      const follower=await handler(request,mediaId,{sql,read,session:async()=>({id:accounts.helper})});
      assert.equal(follower.status,404);
      const friend=await handler(request,mediaId,{sql,read,session:async()=>({id:accounts.reader})});
      assert.equal(friend.status,200);
      assert.equal(friend.headers.get('location'),null);
      assert.equal(await friend.text(),'test');
    }
  });

  await t.test('private posts and their attachments stay author-only even for approved followers',async()=>{
    const secretId=randomUUID(),secretText='Private cedar notebook @reader',mediaId=randomUUID();
    const notifications=[];
    const submit=(viewer,body)=>createPublicPost(new Request('https://rebur.test/api/posts',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),
    }),{
      sql,session:async()=>({id:viewer,post_audience:'private',display_name:'Author'}),
      rateLimit:async()=>{},moderate:async()=>({provider:'test',model:'test',flagged:false,scores:{}}),
      notify:async(...args)=>notifications.push(args),
    });
    const submission=await submit(accounts.author,{id:secretId,text:secretText});
    assert.equal(submission.status,201);
    const {post:secretPost}=await submission.json();
    assert.deepEqual(notifications,[]);
    assert.deepEqual((await get(authorQuery+'&audience=private',accounts.author)).posts.map(post=>post.id),[secretId]);
    const shortIdLookup=await get('post='+secretPost.shortId,accounts.author);
    assert.deepEqual(shortIdLookup.posts.map(post=>post.id),[secretId]);
    assert.equal(shortIdLookup.posts[0].short_id,secretPost.shortId);
    for(const viewer of [accounts.reader,null]){
      for(const params of ['post='+secretId,authorQuery+'&audience=private','q=cedar']){
        assert.deepEqual((await get(params,viewer)).posts,[]);
      }
      assert.ok(!(await get('feed=following',viewer)).posts.some(post=>post.id===secretId));
    }
    assert.equal(await postIndexingDirective('/@author/p/'+secretPost.shortId,sql),'noindex, nofollow, noimageindex');
    await assert.rejects(submit(accounts.author,{quotedPost:secretId,text:''}),error=>error.status===404);
    const [privateReply]=await reply(secretId,'author','A private follow-up');
    for(const [path,body] of [
      ['/api/posts/'+secretId+'/likes',undefined],
      ['/api/replies/'+privateReply.id+'/likes',undefined],
      ['/api/replies',{postId:secretId,text:'Follower attempt'}],
    ]){
      const url=new URL(path,'https://rebur.test');
      const request=new Request(url,{method:'POST',body:body?JSON.stringify(body):undefined});
      const response=await handlePublicContent(request,url,{sql,session:async()=>({id:accounts.reader}),rateLimit:async()=>{}});
      assert.equal(response.status,404);
    }
    await sql`insert into media_assets(id,account_id,quarantine_key,content_type,state,purpose,approved_key,poster_key)
      values (${mediaId},${accounts.author},${mediaId},'video/mp4','published','post','private-video','private-poster')`;
    await sql`insert into public_post_media(post_id,media_id,position,display_name) values (${secretId},${mediaId},0,'Clip')`;
    for(const [handler,key,type] of [[readPublicMedia,'private-video','video/mp4'],[readPublicMediaThumbnail,'private-poster','image/jpeg']]){
      const request=new Request('https://rebur.test/api/media/'+mediaId,{headers:{range:'bytes=0-3'}});
      const deps={sql,read:async(storageKey,{range})=>{
        assert.equal(storageKey,key);
        assert.equal(range,'bytes=0-3');
        return {Body:{transformToWebStream:()=>new Response('test').body},ContentType:type,ContentLength:4,ContentRange:'bytes 0-3/10'};
      }};
      assert.equal((await handler(request,mediaId,{...deps,session:async()=>({id:accounts.reader})})).status,404);
      const authorized=await handler(request,mediaId,{...deps,session:async()=>({id:accounts.author})});
      assert.equal(authorized.status,206);
      assert.equal(authorized.headers.get('location'),null);
      assert.equal(authorized.headers.get('cache-control'),'private, no-store');
      assert.equal(await authorized.text(),'test');
    }
    const publicId=randomUUID();
    assert.equal((await submit(accounts.author,{id:publicId,text:'An explicitly public post',audience:'everyone'})).status,201);
    assert.equal((await get('post='+publicId)).posts[0].audience,'everyone');
  });

  await t.test('post edits preserve the timestamp for audience changes and only use existing attachments',async()=>{
    const id=await post('author','An edit with media');
    const [first,second,third,unattached]=Array.from({length:4},()=>randomUUID());
    for(const mediaId of [first,second,third,unattached]){
      await sql`insert into media_assets(id,account_id,quarantine_key,content_type,state,purpose,approved_key)
        values (${mediaId},${accounts.author},${mediaId},'image/png','published','post',${'approved/'+mediaId})`;
    }
    for(const [position,mediaId] of [first,second,third].entries()){
      await sql`insert into public_post_media(post_id,media_id,position,display_name) values (${id},${mediaId},${position},'Photo')`;
    }
    const reviews=[];
    const patch=(body,viewer=accounts.author)=>updatePublicPost(new Request('https://rebur.test/api/posts/'+id,{
      method:'PATCH',body:JSON.stringify(body),
    }),id,{sql,session:async()=>({id:viewer}),rateLimit:async()=>{},moderate:async text=>{
      reviews.push(text);
      return {provider:'test',model:'test',flagged:false,scores:{}};
    }});
    const current=async()=>(await get('post='+id,accounts.author)).posts[0];
    const editedAt=async()=>(await sql`select edited_at::text from public_posts where id=${id}`)[0].edited_at;
    await assert.rejects(patch({audience:'private'},accounts.reader),error=>error.status===404);
    assert.equal((await patch({audience:'private'})).status,200);
    assert.equal(await editedAt(),null);
    assert.deepEqual((await get('post='+id,accounts.reader)).posts,[]);
    assert.deepEqual(reviews,[]);
    const text='An edit with media';
    const blocks=(...ids)=>[{type:'text',text},...ids.map(mediaId=>({type:'media',mediaId}))];
    for(const invalid of [blocks(first,unattached),blocks(first,first)]){
      await assert.rejects(patch({text,contentBlocks:invalid}),error=>error.code==='invalid_content_blocks');
    }
    assert.deepEqual((await current()).attachments.map(media=>media.id),[first,second,third]);
    const ordered=blocks(third,first);
    assert.equal((await patch({audience:'followers',text,contentBlocks:ordered})).status,200);
    const edited=await current(),timestamp=await editedAt();
    assert.ok(timestamp);
    assert.equal(edited.edited,true);
    assert.equal(edited.audience,'followers');
    assert.deepEqual(edited.attachments.map(media=>media.id),[third,first]);
    assert.deepEqual(edited.content_blocks,[{type:'text',text},{type:'media',position:0},{type:'media',position:1}]);
    assert.equal((await readPublicMedia(new Request('https://rebur.test'),second,{sql,session:async()=>({id:accounts.author})})).status,404);
    assert.equal((await patch({audience:'everyone',text,contentBlocks:ordered})).status,200);
    assert.equal((await current()).audience,'everyone');
    assert.equal(await editedAt(),timestamp);
    assert.deepEqual(reviews,[text]);
    assert.equal((await patch({text:'',contentBlocks:[{type:'media',mediaId:first}]})).status,200);
    assert.equal((await current()).text,'');
    assert.deepEqual((await current()).attachments.map(media=>media.id),[first]);
    await assert.rejects(patch({text:'',contentBlocks:[]}),error=>error.code==='invalid_content_blocks');
  });

  await t.test('post and reply edits preserve visible prior text versions and cascade on deletion',async()=>{
    const id=await post('author','Original post text');
    const dependencies={sql,session:async()=>({id:accounts.author}),rateLimit:async()=>{},moderate:async()=>({provider:'test',model:'test',flagged:false,scores:{}})};
    const postEdit=await updatePublicPost(new Request(`https://rebur.test/api/posts/${id}`,{method:'PATCH',body:JSON.stringify({text:'Updated post text'})}),id,dependencies);
    assert.equal(postEdit.status,200);
    assert.deepEqual((await sql`select body from public_post_versions where post_id=${id}`).map(row=>row.body),['Original post text']);
    const postHistoryUrl=new URL(`https://rebur.test/api/posts/${id}/history`);
    const postHistory=await handlePublicContent(new Request(postHistoryUrl),postHistoryUrl,{sql,session:async()=>null});
    assert.equal(postHistory.status,200);
    assert.deepEqual((await postHistory.json()).versions.map(version=>version.text),['Original post text']);

    const [replyRow]=await reply(id,'author','Original reply text');
    const replyId=replyRow.id,replyUrl=new URL(`https://rebur.test/api/replies/${replyId}`);
    const replyEdit=await handlePublicContent(new Request(replyUrl,{method:'PATCH',body:JSON.stringify({text:'Updated reply text'})}),replyUrl,dependencies);
    assert.equal(replyEdit.status,200);
    assert.deepEqual((await sql`select body from public_reply_versions where reply_id=${replyId}`).map(row=>row.body),['Original reply text']);
    const replyHistoryUrl=new URL(`https://rebur.test/api/replies/${replyId}/history`);
    const replyHistory=await handlePublicContent(new Request(replyHistoryUrl),replyHistoryUrl,{sql,session:async()=>null});
    assert.equal(replyHistory.status,200);
    assert.deepEqual((await replyHistory.json()).versions.map(version=>version.text),['Original reply text']);

    const privateId=await post('author','Private history',{audience:'private'});
    await sql`insert into public_post_versions(post_id,editor_account_id,body) values (${privateId},${accounts.author},'Private prior text')`;
    const privateUrl=new URL(`https://rebur.test/api/posts/${privateId}/history`);
    const denied=await handlePublicContent(new Request(privateUrl),privateUrl,{sql,session:async()=>null});
    assert.equal(denied.status,404);
    await sql`delete from public_posts where id=${id}`;
    assert.equal((await sql`select count(*)::int count from public_post_versions where post_id=${id}`)[0].count,0);
    assert.equal((await sql`select count(*)::int count from public_reply_versions where reply_id=${replyId}`)[0].count,0);
  });

  await t.test('the post character limit applies to both create and edit',async()=>{
    const id=randomUUID(),text='a'.repeat(2048),replacement='b'.repeat(2048);
    const dependencies={
      sql,session:async()=>({id:accounts.author}),rateLimit:async()=>{},
      moderate:async()=>({provider:'test',model:'test',flagged:false,scores:{}}),
    };
    const submit=(method,body)=>{
      const request=new Request('https://rebur.test/api/posts'+(method==='PATCH'?'/'+id:''),{
        method,body:JSON.stringify(body),
      });
      return method==='PATCH'?updatePublicPost(request,id,dependencies):createPublicPost(request,dependencies);
    };
    assert.equal((await submit('POST',{id,text,audience:'private'})).status,201);
    await assert.rejects(submit('POST',{text:text+'a'}),error=>error.code==='invalid_post');
    assert.equal((await submit('PATCH',{text:replacement})).status,200);
    await assert.rejects(submit('PATCH',{text:replacement+'b'}),error=>error.code==='invalid_content_blocks');
    assert.equal((await get('post='+id,accounts.author)).posts[0].text,replacement);
  });
});
