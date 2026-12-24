import {PREVIEW_LINES} from '../../domain/model';
import { isLocalMode, postCharacterLimit } from '../../shared/runtime/app-mode';
import { Avatar } from '../../shared/ui/Avatar';
import { PersonName } from '../../shared/ui/PersonName';
import { PreviewText } from '../../shared/ui/PreviewText';
import { useState } from 'react';
import { Repeat2 } from 'lucide-react';
import { type Person, type Post } from '../../domain/model';

export function EditReplyForm({text,onSave}:{text:string;onSave:(text:string)=>void}) {
  const [value,setValue]=useState(text);
  const valid=!!value.trim();
  return <form className="stack-form notes-composer edit-composer" onSubmit={event=>{event.preventDefault();if(valid)onSave(value.trim());}}>
    <textarea aria-label="Edit reply" autoFocus value={value} onChange={event=>setValue(event.target.value)} rows={8} maxLength={3000} required/>
    <div className="edit-composer-bottom"><button className="button primary" disabled={!valid}>Save changes</button></div>
  </form>;
}
export function RepostForm({post,author,reposter,onCancel,onSubmit}:{post:Pick<Post,'text'>;author?:Person;reposter?:Person;onCancel:()=>void;onSubmit:(comment:string)=>void|Promise<void>}) {
  const MAX_POST_CHARS=postCharacterLimit();
  const [comment,setComment]=useState(''),[busy,setBusy]=useState(false);
  return <form className="stack-form" onSubmit={async e=>{e.preventDefault();if(busy||comment.length>MAX_POST_CHARS)return;setBusy(true);try{await onSubmit(comment.trim());}finally{setBusy(false);}}}>
    <p className="dialog-description">Add a comment to your repost, or repost without one.</p>
    <div className="repost-composer-person"><Avatar person={reposter}/><PersonName person={reposter}/></div>
    <label>Your comment<textarea autoFocus value={comment} onChange={e=>setComment(e.target.value)} rows={3} maxLength={MAX_POST_CHARS} placeholder="Write a comment…"/></label>
    <div className="quoted-post repost-composer-quote"><div className="repost-identity"><Avatar person={author} size="small"/><PersonName person={author}/></div><p className="quoted-post-body"><PreviewText text={post.text} maxLines={PREVIEW_LINES}/></p></div>
    <div className="dialog-actions"><button type="button" className="button secondary" onClick={onCancel}>Cancel</button><button className="button primary" disabled={busy}><Repeat2 size={16}/>{busy?'Reposting…':'Repost'}</button></div>
  </form>;
}
export function ReportForm({onSubmit}:{onSubmit:(category:string,description:string)=>Promise<void>}) {
  const [category,setCategory]=useState('spam');const [description,setDescription]=useState('');const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  return <form className="stack-form" onSubmit={async event=>{event.preventDefault();setBusy(true);setError('');try{await onSubmit(category,description.trim());}catch(reason){setError(reason instanceof Error?reason.message:'Could not send this report.');}finally{setBusy(false);}}}><p className="dialog-description">{isLocalMode()?'Test reports stay in this browser.':'Reports are sent to Rebur’s moderation queue. Avoid including unnecessary sensitive details.'}</p><label>Reason<select value={category} onChange={event=>setCategory(event.target.value)}><option value="spam">Spam or misleading content</option><option value="harassment">Harassment or threats</option><option value="safety_concern">Safety concern</option><option value="impersonation">Impersonation</option><option value="privacy">Private information</option><option value="other">Other</option></select></label><label>Details (optional)<textarea value={description} onChange={event=>setDescription(event.target.value)} maxLength={2000} rows={3}/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy}>{busy?'Sending…':'Send report'}</button></form>;
}
