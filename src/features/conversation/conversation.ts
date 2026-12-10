import type {Data,Post,Reply} from '../../domain/model';

export type ReplyNavigationState={stack:string[];depth:number};
export type ReplyConversationHistory={postId:string;nav:ReplyNavigationState;targetPostId:string;entryDepth:number};

export function previousReplyView(postId:string,nav:ReplyNavigationState,history:ReplyConversationHistory[]):{postId:string;nav:ReplyNavigationState;history:ReplyConversationHistory[]}|null{
  const previous=history.at(-1);
  // A preview can open directly on a reply. Its unseen post root is not a Back step.
  if(previous&&(nav.depth===0||previous.targetPostId===postId&&nav.depth<=previous.entryDepth)){
    return {postId:previous.postId,nav:previous.nav,history:history.slice(0,-1)};
  }
  if(nav.depth>0){
    const depth=nav.depth-1;
    return {postId,nav:{stack:nav.stack.slice(0,depth),depth},history};
  }
  return null;
}

export function replyFeedback(data:Data,id:string,user:string,direction:'like'|'dislike'):Data{
  if(!data.replies.some(reply=>reply.id===id)||!data.people.some(person=>person.id===user))return data;
  const likes=new Set(data.likes[id]||[]),dislikes=new Set(data.dislikes?.[id]||[]);
  const selected=direction==='like'?likes:dislikes,other=direction==='like'?dislikes:likes;
  if(selected.has(user))selected.delete(user);else selected.add(user);
  other.delete(user);
  return {...data,likes:{...data.likes,[id]:[...likes]},dislikes:{...data.dislikes,[id]:[...dislikes]}};
}

type LibraryContribution={kind:'post';post:Post}|{kind:'reply';post:Post;reply:Reply};
function libraryContributions(data:Data,user:string,ids:string[]):LibraryContribution[]{
  const blocked=new Set(data.blocks[user]||[]),posts=new Map(data.posts.filter(post=>!blocked.has(post.author)).map(post=>[post.id,post]));
  const replies=new Map(data.replies.filter(reply=>!blocked.has(reply.author)).map(reply=>[reply.id,reply]));
  return [...new Set(ids)].flatMap<LibraryContribution>(id=>{
    const post=posts.get(id);
    if(post)return [{kind:'post' as const,post}];
    const reply=replies.get(id),parent=reply&&posts.get(reply.post);
    return reply&&parent?[{kind:'reply' as const,post:parent,reply}]:[];
  });
}

export function savedContributions(data:Data,user:string){
  return libraryContributions(data,user,[...new Set(data.saves[user]||[])].reverse());
}

export function likedContributions(data:Data,user:string){
  const ids=Object.keys(data.likes).filter(id=>data.likes[id].includes(user));
  const created=(item:LibraryContribution)=>item.kind==='reply'?item.reply.created:item.post.created;
  return libraryContributions(data,user,ids).sort((a,b)=>created(b)-created(a));
}

export function conversationAncestors(replies:Reply[],replyId:string):Reply[]{
  const selected=replies.find(reply=>reply.id===replyId);
  if(!selected)return [];
  const ancestors:Reply[]=[],seen=new Set([selected.id]);
  let parentId=selected.parent;
  while(parentId&&!seen.has(parentId)){
    seen.add(parentId);
    const parent=replies.find(reply=>reply.id===parentId&&reply.post===selected.post);
    if(!parent)break;
    ancestors.push(parent);parentId=parent.parent;
  }
  return ancestors.reverse();
}

export function conversationReplyTarget(replies:Reply[],postId:string,selectedId?:string,explicitId?:string|null):Reply|undefined{
  if(explicitId===null)return;
  for(const id of [explicitId,selectedId]){
    const reply=id?replies.find(reply=>reply.id===id&&reply.post===postId):undefined;
    if(reply)return reply;
  }
}
