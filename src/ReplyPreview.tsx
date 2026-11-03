import type {ReactNode} from 'react';
import {ArrowRight} from 'lucide-react';
import {Avatar} from './Avatar';
import type {Person,Reply} from './model';

export function ReplyPreview({person,reply,timeLabel,onProfile,onOpen,matching=false,actions,children}:{
  person?:Person;reply:Reply;timeLabel:string;onProfile:()=>void;onOpen:()=>void;matching?:boolean;actions?:ReactNode;children:ReactNode;
}) {
  return <div className={`reply-preview-card ${matching?'search-reply-match':'post-reply-preview'}`} onClick={event=>event.stopPropagation()}>
    <button type="button" className="reply-preview-avatar" aria-label={`View ${person?.name||'reply author'} profile`} onClick={onProfile}><Avatar person={person} size="small"/></button>
    <div className="reply-preview-main">
      <div className="reply-preview-byline">
        <button type="button" className="reply-preview-person" aria-label={`View @${person?.username||'unknown'} profile`} onClick={onProfile}><strong>{person?.name||'Deleted profile'}</strong><span>@{person?.username||'unknown'}</span></button>
        <time dateTime={new Date(reply.created).toISOString()}>{timeLabel}{reply.edited?' · edited':''}</time>
      </div>
      {matching&&<span className="reply-preview-label">Matching reply</span>}
      <button type="button" className="reply-preview-content" aria-label={`Open reply by ${person?.name||'author'}`} onClick={onOpen}>{children}</button>
      <div className="reply-preview-actions">{actions}<button type="button" className="reply-preview-open text-action" onClick={onOpen}>View reply in conversation<ArrowRight size={13}/></button></div>
    </div>
  </div>;
}
