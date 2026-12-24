import { likedContributions, savedContributions } from '../conversation/conversation';
import { useDiscovery } from './useDiscovery';
import { type PostAudience } from '../../domain/settings';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bookmark, ThumbsUp } from 'lucide-react';
import { type Data, type Person, type Post, type Reply } from '../../domain/model';

export type DiscoveryResult=ReturnType<typeof useDiscovery>;
export function DiscoveryControls({result,search=false,library=false}:{result:DiscoveryResult;search?:boolean;library?:boolean}){
  const moreRef=useRef<HTMLButtonElement>(null);
  const loadMoreRef=useRef(result.loadMore);loadMoreRef.current=result.loadMore;
  const canAutoLoad=result.hasMore&&!result.error&&!result.loading;
  useEffect(()=>{
    const button=moreRef.current;
    if(!button||!canAutoLoad||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))loadMoreRef.current();},{rootMargin:'800px 0px'});
    observer.observe(button);
    return()=>observer.disconnect();
  },[canAutoLoad]);
  return <div className="discovery-controls">
    {result.loading&&<p role="status" className="sr-only">{search?'Searching conversations…':library?'Loading your library…':'Loading posts…'}</p>}
    {result.error&&<div role="alert"><p>{result.error}</p><button className="button secondary small-button" onClick={result.retry}>Try again</button></div>}
    {result.hasMore&&!result.error&&<button ref={moreRef} className="button secondary" disabled={result.loading} onClick={result.loadMore}>
      Load more {search?'results':library?'items':'posts'}
    </button>}
  </div>;
}

export function FeedSkeleton(){
  return <div className="feed-skeleton" role="status" aria-label="Loading posts">{[0,1,2].map(row=><div className="feed-skeleton-row" key={row} aria-hidden="true"><span className="feed-skeleton-avatar"/><span className="feed-skeleton-lines"><span/><span/><span/></span></div>)}</div>;
}

export function ProfileContributions({data,profile,discovery,submittedPostIds,readRevision,onContent,postCard,replyCard,libraryReplyCard,empty}:{
  data:Data;
  profile:Person;
  discovery:DiscoveryResult;
  submittedPostIds:string[];
  readRevision:()=>number;
  onContent:(payload:unknown)=>void;
  postCard:(post:Post)=>ReactNode;
  replyCard:(post:Post,reply:Reply)=>ReactNode;
  libraryReplyCard:(post:Post,reply:Reply,kind:'liked'|'saved')=>ReactNode;
  empty:(title:string,body:string,icon?:ReactNode)=>ReactNode;
}){
  const [tab,setTab]=useState<'posts'|'reposts'|'replies'|'library'>('posts');
  const [filter,setFilter]=useState<'all'|'public'|'friends'|'private'>('all');
  const [library,setLibrary]=useState<'liked'|'saved'>('liked');
  const owner=data.current===profile.id;
  const inLibrary=owner&&tab==='library';
  const audience=owner&&tab==='posts'&&filter!=='all'?
    {public:'everyone',friends:'followers',private:'private'}[filter] as PostAudience:undefined;
  const filteredDiscovery=useDiscovery({
    page:inLibrary?library:audience?'profile':'',query:'',viewer:data.current,
    authorId:audience?profile.id:undefined,audience,onContent,readRevision,
  });
  const activeDiscovery=inLibrary||audience?filteredDiscovery:discovery;
  const hasMediaInProgress=owner&&data.posts.some(post=>post.author===profile.id&&post.publicationState==='held'&&post.attachments?.some(attachment=>['requested','uploaded','processing'].includes(attachment.state||'')||['queued','running','retry'].includes(attachment.processingJobState||'')));
  const refreshRef=useRef(activeDiscovery.refresh);refreshRef.current=activeDiscovery.refresh;
  useEffect(()=>{if(!hasMediaInProgress)return;const timer=window.setInterval(()=>refreshRef.current(),6000);return()=>window.clearInterval(timer);},[hasMediaInProgress]);
  const contributions=(ids:string[]|null)=>{
    const loaded=ids&&new Set([...ids,...submittedPostIds]);
    return data.posts.filter(post=>post.author===profile.id&&(owner||!post.audience||post.audience==='everyone')&&
      (!loaded||loaded.has(post.id)||post.delivery)).sort((a,b)=>b.created-a.created);
  };
  const items=contributions(discovery.ids);
  const posts=items.filter(post=>!post.quotedPost&&!post.quotedReply);
  const reposts=items.filter(post=>post.quotedPost||post.quotedReply);
  const filteredPosts=audience?contributions(filteredDiscovery.ids).filter(post=>
    !post.quotedPost&&!post.quotedReply&&(post.audience||'everyone')===audience):posts;
  const visiblePosts=new Map(data.posts.map(post=>[post.id,post]));
  const replies=data.replies.flatMap(reply=>{
    if(reply.parent||reply.author!==profile.id)return [];
    const post=visiblePosts.get(reply.post);
    return post?[{post,reply}]:[];
  });
  const showEmpty=!activeDiscovery.loading&&!activeDiscovery.error;
  const libraryItems=inLibrary?(library==='liked'?likedContributions(data,profile.id):savedContributions(data,profile.id)):[];
  return <>
    <div className="profile-tabs" role="tablist" aria-label="Profile contributions">
      <button role="tab" aria-selected={tab==='posts'} onClick={()=>setTab('posts')}>Posts <span>{posts.length}</span></button>
      <button role="tab" aria-selected={tab==='reposts'} onClick={()=>setTab('reposts')}>Reposts <span>{reposts.length}</span></button>
      <button role="tab" aria-selected={tab==='replies'} onClick={()=>setTab('replies')}>Replies <span>{replies.length}</span></button>
      {owner&&<button role="tab" aria-selected={inLibrary} onClick={()=>setTab('library')}>Library</button>}
    </div>
    <div role="tabpanel" aria-label={inLibrary?'Library':tab}>
      {tab==='posts'&&<>
        {owner&&<div className="profile-subtabs" role="group" aria-label="Post visibility">
          <button type="button" aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>All</button>
          <button type="button" aria-pressed={filter==='public'} onClick={()=>setFilter('public')}>Public</button>
          <button type="button" aria-pressed={filter==='friends'} onClick={()=>setFilter('friends')}>Friends</button>
          <button type="button" aria-pressed={filter==='private'} onClick={()=>setFilter('private')}>Private</button>
        </div>}
        {owner&&filter==='friends'&&<p className="profile-subtab-note">Visible to people you follow who follow you back.</p>}
        {owner&&filter==='private'&&<p className="profile-subtab-note">Only you can see these posts.</p>}
        {filteredPosts.length?filteredPosts.map(postCard):showEmpty&&empty(
          filter==='public'?'No public posts yet.':filter==='friends'?'No friends-only posts yet.':filter==='private'?'No private posts yet.':'No posts yet.',
          owner?'Posts you publish will appear here.':'Public posts from this profile will appear here.',
        )}
      </>}
      {tab==='reposts'&&(reposts.length?reposts.map(postCard):showEmpty&&empty('No reposts yet.',owner?'Posts you repost will appear here.':'Reposts from this profile will appear here.'))}
      {tab==='replies'&&(replies.length?replies.map(({post,reply})=>replyCard(post,reply)):showEmpty&&empty('No replies yet.',owner?'Replies you write will appear here.':'Replies from this profile will appear here.'))}
      {inLibrary&&<>
        <div className="profile-subtabs" role="group" aria-label="Library filters">
          <button type="button" aria-pressed={library==='liked'} onClick={()=>setLibrary('liked')}>Liked</button>
          <button type="button" aria-pressed={library==='saved'} onClick={()=>setLibrary('saved')}>Saved</button>
        </div>
        {libraryItems.length?libraryItems.map(item=>item.kind==='post'?postCard(item.post):libraryReplyCard(item.post,item.reply,library)):
          showEmpty&&empty(library==='liked'?'Nothing liked yet.':'Nothing saved yet.',
            library==='liked'?'Posts and replies you like will appear here.':'Save posts and replies to find them here.',
            library==='liked'?<ThumbsUp size={25}/>:<Bookmark size={25}/>)
        }
      </>}
      <DiscoveryControls result={activeDiscovery} library={inLibrary}/>
    </div>
  </>;
}
