import { relative } from '../../shared/format';
import { PostBylineMeta } from './ReplyPreview';
import { conversationAncestors } from './conversation';
import { Avatar } from '../../shared/ui/Avatar';
import { PersonName } from '../../shared/ui/PersonName';
import { LinkifiedText } from '../../shared/ui/LinkifiedText';
import { type ContentVersion, type HistoryTarget } from './VersionHistoryDialog';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { directReplies, replyDescendantCount, type Person, type Reply } from '../../domain/model';

export type ReplyViewProps={replies:Reply[];person:(id:string)=>Person|undefined;hold:(id:string,author:string)=>Record<string,unknown>;more:(id:string,author:string)=>ReactNode;actions:(reply:Reply)=>ReactNode;onOpen:(id:string)=>void;onProfile:(id:string)=>void;openHistory:(type:HistoryTarget['type'],id:string,text:string,versions?:ContentVersion[])=>void};
export const compactNumber=(n:number)=>new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n);
export function ReplyArticle({reply,detail=false,...v}:ReplyViewProps&{reply:Reply;detail?:boolean}) {
  return <article className={detail?'reply reply-detail':'reply'} {...v.hold(reply.id,reply.author)}>{v.more(reply.id,reply.author)}
    <button type="button" className="reply-author-avatar" aria-label={'View '+(v.person(reply.author)?.name||'reply author')+' profile'} onClick={()=>v.onProfile(reply.author)}><Avatar person={v.person(reply.author)} size="small"/></button>
    <div className="reply-main">
      <div className="reply-header"><button type="button" className="reply-author-profile" aria-label={'View @'+(v.person(reply.author)?.username||'unknown')+' profile'} onClick={()=>v.onProfile(reply.author)}><PersonName person={v.person(reply.author)}/></button><PostBylineMeta entry={reply} timeLabel={relative(reply.created)} onHistory={()=>v.openHistory('reply',reply.id,reply.text,reply.history)}/></div>
      <p>{detail?<LinkifiedText text={reply.text}/>:<button type="button" className="reply-content-open" title={'Open reply by '+(v.person(reply.author)?.name||'author')} onClick={()=>v.onOpen(reply.id)}>{reply.text}</button>}</p>
      {v.actions(reply)}
    </div>
  </article>;
}
export function ReplyEntry({reply,...v}:ReplyViewProps&{reply:Reply}) {
  return <div className="reply-entry"><ReplyArticle reply={reply} {...v}/></div>;
}
export function ReplyPanel({postId,parentId,roots,originalPost,originalContext,scrollPositions,pageScroll=false,anchor:startAt='replies',...v}:ReplyViewProps&{postId:string;parentId?:string;roots:Reply[];originalPost:ReactNode;originalContext:ReactNode;scrollPositions:Map<string,number>;pageScroll?:boolean;anchor?:'post'|'replies'}) {
  const viewRef=useRef<HTMLDivElement>(null),selectedRef=useRef<HTMLDivElement>(null),historyRef=useRef<HTMLDivElement>(null);
  const parent=parentId?v.replies.find(reply=>reply.id===parentId):undefined;
  const ancestors=parent?conversationAncestors(v.replies,parent.id):[];
  const children=parent?directReplies(v.replies,parent.id):roots;
  useLayoutEffect(()=>{
    const panel=viewRef.current;
    if(!panel)return;
    const key=postId+':'+(parentId||'post'),saved=scrollPositions.get(key);
    if(parentId)panel.focus({preventScroll:true});
    const scroller:HTMLElement|Window=pageScroll?window:panel;
    const read=()=>pageScroll?window.scrollY:panel.scrollTop;
    const write=(y:number)=>{if(pageScroll)window.scrollTo(0,y);else panel.scrollTop=y;};
    const top=(element:HTMLElement)=>pageScroll?element.getBoundingClientRect().top+window.scrollY:element.offsetTop;
    let userScrolled=false;
    const align=()=>{
      if(userScrolled)return;
      if(saved!==undefined){write(saved);return;}
      if(parentId){if(selectedRef.current)write(Math.max(0,top(selectedRef.current)-(pageScroll?64:12)));return;}
      if(pageScroll||startAt==='post'){write(0);return;}
      const anchor=panel.querySelector<HTMLElement>('.conversation-original .post-footer')||panel.querySelector<HTMLElement>('.conversation-replies-heading');
      write(Math.max(0,(anchor?.offsetTop??0)-56));
    };
    const markScrolled=()=>{userScrolled=true;};
    const remember=()=>scrollPositions.set(key,read());
    align();
    const observer=new ResizeObserver(align);
    if(historyRef.current)observer.observe(historyRef.current);
    observer.observe(panel);
    scroller.addEventListener('wheel',markScrolled,{passive:true});scroller.addEventListener('touchstart',markScrolled,{passive:true});scroller.addEventListener('pointerdown',markScrolled,{passive:true});scroller.addEventListener('keydown',markScrolled);
    if(pageScroll)window.addEventListener('scroll',remember,{passive:true});
    return()=>{if(!pageScroll)remember();observer.disconnect();scroller.removeEventListener('wheel',markScrolled);scroller.removeEventListener('touchstart',markScrolled);scroller.removeEventListener('pointerdown',markScrolled);scroller.removeEventListener('keydown',markScrolled);if(pageScroll)window.removeEventListener('scroll',remember);};
  },[postId,parentId,scrollPositions,pageScroll,startAt]);
  const count=parent?replyDescendantCount(v.replies,parent.id):v.replies.length;
  return <div ref={viewRef} className="replies-panel conversation-panel" onScroll={event=>scrollPositions.set(postId+':'+(parentId||'post'),event.currentTarget.scrollTop)} tabIndex={0} aria-label={parent?'Reply conversation':'Post and replies'}>
    {parentId&&!parent?<div className="reply-empty">This reply is no longer available.</div>:<>
      {parent&&<div ref={historyRef} className="conversation-history">{originalContext}{ancestors.map(ancestor=><div className="replies-history-entry" key={ancestor.id}><ReplyArticle reply={ancestor} {...v}/></div>)}</div>}
      <div className={parent?'conversation-focal-content':undefined}>
        <div ref={selectedRef} className="conversation-selected">{parent?<ReplyArticle reply={parent} detail {...v}/>:originalPost}</div>
        <div className="conversation-replies-heading"><h3>Replies <span>{compactNumber(count)}</span></h3></div>
        {children.length?<div className="reply-list">{children.map(child=><ReplyEntry key={child.id} reply={child} {...v}/>)}</div>:<div className="reply-empty">No replies yet. Start the conversation.</div>}
      </div>
    </>}
  </div>;
}
