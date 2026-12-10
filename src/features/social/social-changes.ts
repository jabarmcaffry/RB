import type {Data,Post,Reply} from '../../domain/model';

export const membership=(values:string[]|undefined,id:string,present:boolean)=>present?[...new Set([...(values||[]),id])]:(values||[]).filter(value=>value!==id);

// These changes express an intent, rather than toggling. They can be replayed
// over newer server data while another request is still pending.
export function feedback(data:Data,kind:'post'|'reply',id:string,actor:string,liked:boolean,disliked:boolean,count?:number):Data{
  const update=<T extends Post|Reply>(item:T):T=>item.id===id?{...item,serverLiked:liked,serverLikeCount:count??Math.max(0,(item.serverLikeCount||0)+Number(liked)-Number(!!item.serverLiked))}:item;
  return {...data,...(kind==='post'?{posts:data.posts.map(update)}:{replies:data.replies.map(update)}),likes:{...data.likes,[id]:membership(data.likes[id],actor,liked)},dislikes:{...data.dislikes,[id]:membership(data.dislikes?.[id],actor,disliked)}};
}

export function following(data:Data,actor:string,id:string,follow:boolean,requested:boolean):Data{
  const wasFollowing=(data.follows[actor]||[]).includes(id),delta=Number(follow)-Number(wasFollowing);
  return {...data,follows:{...data.follows,[actor]:membership(data.follows[actor],id,follow)},followRequests:[...(data.followRequests||[]).filter(request=>request.requester!==actor||request.recipient!==id),...(requested?[{requester:actor,recipient:id,created:Date.now()}]:[])],people:data.people.map(person=>person.id===id&&person.followers!==undefined?{...person,followers:Math.max(0,person.followers+delta)}:person.id===actor&&person.followingCount!==undefined?{...person,followingCount:Math.max(0,person.followingCount+delta)}:person)};
}

export function blocking(data:Data,actor:string,id:string,blocked:boolean):Data{
  let next={...data,blocks:{...data.blocks,[actor]:membership(data.blocks[actor],id,blocked)}};
  if(blocked){next=following(following(next,actor,id,false,false),id,actor,false,false);}
  return next;
}

export function repostState(data:Data,kind:'post'|'reply',id:string,active:boolean,repostId?:string):Data{
  const update=<T extends Post|Reply>(item:T):T=>item.id===id?{...item,serverRepostedByViewer:active,serverRepostId:active?repostId:undefined,serverRepostCount:Math.max(0,(item.serverRepostCount||0)+Number(active)-Number(!!item.serverRepostedByViewer))}:item;
  return {...data,...(kind==='post'?{posts:data.posts.map(update)}:{replies:data.replies.map(update)})};
}

export const putPost=(data:Data,post:Post):Data=>({...data,posts:[post,...data.posts.filter(item=>item.id!==post.id)]});
export const putReply=(data:Data,reply:Reply):Data=>({...data,replies:[...data.replies.filter(item=>item.id!==reply.id),reply]});

export function deleteReply(data:Data,id:string):Data{
  const removed=new Set([id]);let changed=true;
  while(changed){changed=false;for(const item of data.replies)if(item.parent&&removed.has(item.parent)&&!removed.has(item.id)){removed.add(item.id);changed=true;}}
  return {...data,posts:data.posts.filter(post=>!post.quotedReply||!removed.has(post.quotedReply)),replies:data.replies.filter(item=>!removed.has(item.id)),likes:Object.fromEntries(Object.entries(data.likes).filter(([key])=>!removed.has(key)))};
}
