import type {Data,Person,Post,Reply,PostBlock} from '../../domain/model';

// Shared by posts and the originals they repost, so a repost never loses the original's media.
function mediaOf(item:any){
  const attachments=Array.isArray(item.attachments)?item.attachments:[],blocks:PostBlock[]=Array.isArray(item.content_blocks)?item.content_blocks.flatMap((block:any)=>block?.type==='text'&&typeof block.text==='string'?[{type:'text' as const,text:block.text}]:block?.type==='media'?(()=>{const attachment=attachments.find((item:any)=>item.position===block.position);return attachment?[{type:'media' as const,attachment}]:[];})():[]):[];
  return {attachments,blocks:blocks.length?blocks:undefined};
}

export function mergePublicContent(current:Data,payload:any):Data{
  if(!payload?.posts)return current;const stubs=new Set<Post>();const knownPeople=new Map(current.people.map(person=>[person.id,person]));const remotePeople=new Map<string,Person>(),remotePosts:Post[]=[],remoteReplies:Reply[]=[],likes={...current.likes};
  function rememberLike(id:string,liked:boolean){
    if(!current.current)return;
    const people=likes[id]||[];
    likes[id]=liked?[...new Set([...people,current.current])]:people.filter(person=>person!==current.current);
  }
  function rememberAuthor(item:any):Person {
    const known=knownPeople.get(item.author);
    const person:Person={
      bio:'',color:'sage',...known,id:item.author,name:item.name||item.username,username:item.username,
      ...(typeof item.verified==='boolean'?{verified:item.verified}:{}),
      ...(item.avatar_id!==undefined?{avatarId:item.avatar_id}:{}),
    };
    remotePeople.set(person.id,person);
    return person;
  }
  for(const item of payload.posts){
    const author=rememberAuthor(item);
    const {attachments,blocks}=mediaOf(item);remotePosts.push({id:item.id,author:author.id,text:item.text,topic:'',created:new Date(item.created_at).getTime(),audience:item.audience,ai:item.ai,edited:item.edited===true,serverBacked:true,publicationState:item.publication_state==='held'?'held':'published',searchOnly:item.search_only===true,attachments,blocks,serverLikeCount:Number(item.like_count||0),serverRankingLikeCount:Number(item.ranking_like_count||0),serverFollowedEndorsed:item.followed_endorsed===true,serverLiked:item.liked_by_viewer===true,serverRepostCount:Number(item.repost_count||0),serverRepostedByViewer:!!item.viewer_repost_id,serverRepostId:item.viewer_repost_id||undefined,quotedPost:item.quoted_post||undefined,quotedReply:item.quoted_reply||undefined,quotedReplyData:item.quoted_reply_data?{id:item.quoted_reply_data.id,post:item.quoted_reply_data.post,author:item.quoted_reply_data.author,text:item.quoted_reply_data.text,views:Number(item.quoted_reply_data.views||0),created:new Date(item.quoted_reply_data.created).getTime(),edited:item.quoted_reply_data.edited===true,serverBacked:true}:undefined});
    if(item.quoted_post_data&&!remotePosts.some(post=>post.id===item.quoted_post_data.id)){const quote=item.quoted_post_data,quoteAuthor=rememberAuthor(quote);const stub:Post={id:quote.id,author:quoteAuthor.id,text:quote.text,topic:'',created:new Date(quote.created).getTime(),audience:quote.audience,ai:quote.ai,edited:quote.edited===true,serverBacked:true,searchOnly:quote.search_only===true,...mediaOf(quote),quotedPost:undefined};stubs.add(stub);remotePosts.push(stub);}
    if(item.quoted_reply_data)rememberAuthor(item.quoted_reply_data);
    for(const entry of item.replies||[]){
      const replyPerson=rememberAuthor(entry);
      remoteReplies.push({id:entry.id,post:entry.post,author:replyPerson.id,text:entry.text,views:Number(entry.views||0),parent:entry.parent||undefined,created:new Date(entry.created).getTime(),edited:entry.edited===true,serverBacked:true,serverLikeCount:Number(entry.likeCount||0),serverLiked:entry.likedByViewer===true,serverRepostCount:Number(entry.repostCount||0),serverRepostedByViewer:!!entry.viewerRepostId,serverRepostId:entry.viewerRepostId||undefined});
      rememberLike(entry.id,entry.likedByViewer===true);
    }
    rememberLike(item.id,item.liked_by_viewer===true);
  }
  for(const item of payload.posts){
    const post=remotePosts.find(candidate=>candidate.id===item.id);
    if(post){post.shortId=item.short_id||undefined;if(post.quotedReplyData&&item.quoted_reply_data)post.quotedReplyData.shortId=item.quoted_reply_data.short_id||undefined;}
    const quoted=item.quoted_post_data&&remotePosts.find(candidate=>candidate.id===item.quoted_post_data.id);
    if(quoted)quoted.shortId=item.quoted_post_data.short_id||undefined;
    for(const entry of item.replies||[]){const reply=remoteReplies.find(candidate=>candidate.id===entry.id);if(reply)reply.shortId=entry.shortId||entry.short_id||undefined;}
  }
  const settings={...current.settings};for(const item of payload.posts){if(typeof item.private_account==='boolean')settings[item.author]={...settings[item.author],privateAccount:item.private_account};const quote=item.quoted_post_data;if(quote&&typeof quote.privateAccount==='boolean')settings[quote.author]={...settings[quote.author],privateAccount:quote.privateAccount};}
  const refreshedPosts=new Set<string>(payload.posts.map((post:{id:string})=>post.id));
  const people=[...current.people.filter(person=>!remotePeople.has(person.id)),...remotePeople.values()],posts=new Map(current.posts.map(post=>[post.id,post])),replies=new Map([...current.replies.filter(reply=>!reply.serverBacked||!refreshedPosts.has(reply.post)),...remoteReplies].map(reply=>[reply.id,reply]));
  for(const post of remotePosts){
    const known=posts.get(post.id);
    // A reposted original arrives as a partial copy: it may fill gaps but never replaces what is known.
    posts.set(post.id,stubs.has(post)&&known?{...known,attachments:known.attachments?.length?known.attachments:post.attachments,blocks:known.blocks||post.blocks}:post);
  }
  return {...current,people,settings,posts:[...posts.values()],replies:[...replies.values()],likes};
}
