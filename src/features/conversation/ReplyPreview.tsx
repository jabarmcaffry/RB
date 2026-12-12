import type {ReactNode} from 'react';
import {ArrowRight,Repeat2} from 'lucide-react';
import {Avatar} from '../../shared/ui/Avatar';
import {VerifiedBadge} from '../../shared/ui/VerifiedBadge';
import type {Person,Post} from '../../domain/model';

type PreviewEntry=Pick<Post,'created'|'edited'|'views'>;

export function PostBylineMeta({entry,timeLabel,onHistory}:{entry:PreviewEntry;timeLabel:string;onHistory?:()=>void}){
  const views=entry.views||0;
  return <div className="post-byline-meta">
    <span className="byline-item"><span className="byline-separator" aria-hidden="true">·</span><time dateTime={new Date(entry.created).toISOString()}>{timeLabel}</time></span>
    <span className="post-view-count">
      <span className="byline-separator" aria-hidden="true">·</span><span>{views.toLocaleString()} {views===1?'view':'views'}</span>
    </span>
    {entry.edited&&<span className="byline-item edited-byline"><span className="byline-separator" aria-hidden="true">·</span>{onHistory?<button type="button" className="edited-history-button" aria-haspopup="dialog" onClick={event=>{event.stopPropagation();onHistory();}}>edited</button>:<span>edited</span>}</span>}
  </div>;
}

export function ConversationPreview({person,entry,timeLabel,onProfile,onOpen,onHistory,kind='reply',label,variant='plain',href,media,replyCount,children}:{
  person?:Person;entry:PreviewEntry;timeLabel:string;onProfile:()=>void;onOpen:()=>void;onHistory?:()=>void;
  kind?:'post'|'reply';label?:string;variant?:'plain'|'search'|'quote'|'detail';href?:string;media?:ReactNode;replyCount?:number;children?:ReactNode;
}) {
  const openLabel=kind==='post'?'View original post':'View reply in conversation';
  const hasReplyCount=replyCount!==undefined;
  const replyLabel=hasReplyCount?`${replyCount.toLocaleString()} ${replyCount===1?'reply':'replies'}`:undefined;
  const framed=variant==='search'||variant==='quote';
  const cardClass=framed?`context-preview ${variant==='quote'?'quote-context':''}`:`post-reply-preview ${variant==='detail'?'detail-reply-preview':''}`;
  return <div className={`reply-preview-card ${cardClass}${hasReplyCount?' has-reply-count':''}`} onClick={event=>event.stopPropagation()}>
    <button type="button" className="reply-preview-avatar" aria-label={`View ${person?.name||(kind==='reply'?'reply author':'author')} profile`} onClick={onProfile}><Avatar person={person} size="small"/></button>
    <div className="reply-preview-main">
      <div className={`reply-preview-byline ${kind==='post'?'quoted-post-byline':''}`}>
        <button type="button" className="reply-preview-person" aria-label={`View @${person?.username||'unknown'} profile`} onClick={onProfile}><strong>{person?.name||'Deleted profile'}<VerifiedBadge verified={person?.verified}/></strong><span>@{person?.username||'unknown'}</span></button>
        <PostBylineMeta entry={entry} timeLabel={timeLabel} onHistory={onHistory}/>
        {label&&<span className="reply-preview-label">
          {variant==='quote'&&<Repeat2 size={12} aria-hidden="true"/>}{label}
        </span>}
      </div>
      {children&&<button type="button" className="reply-preview-content" aria-label={`Open ${kind} by ${person?.name||'author'}`} onClick={onOpen}>{framed?<span>{children}</span>:children}</button>}
      {media}
      <div className="reply-preview-actions">
        {href
          ?<a className="reply-preview-open text-action" href={href} onClick={event=>{
            if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onOpen();}
          }}>{openLabel}<ArrowRight size={13}/></a>
          :<button type="button" className="reply-preview-open text-action" onClick={onOpen}>
            {replyLabel??openLabel}<ArrowRight size={hasReplyCount?15:13}/>
          </button>}
      </div>
    </div>
  </div>;
}
