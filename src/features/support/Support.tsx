import {FeedSkeleton} from '../discovery/FeedParts';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {supportActionsFor,type AppActionStore} from './support-actions';
import {ArrowLeft,ArrowRight,Plus,RefreshCw,Send} from 'lucide-react';
import {appFetch,isLocalMode} from '../../shared/runtime/app-mode';
import {supportCategories,type SupportTicket,type RemovalNotice} from '../../domain/support';
import './support.css';

async function request(path:string,init?:RequestInit){
  const response=await appFetch(path,{...init,credentials:'same-origin',headers:{...(init?.body?{'content-type':'application/json'}:{}),...init?.headers}});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||'Could not load support requests. Please try again.');
  return result;
}
const emptyNotice:RemovalNotice={location:'',contact:'',signature:'',goodFaith:false,authorized:false};
const statusLabel=(ticket:SupportTicket)=>ticket.status==='waiting'?'Rebur replied':ticket.status==='closed'?'Closed':'Open';
const date=(value:string)=>new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});

function Thread({ticket,admin=false,busy,onReply,onClose}:{ticket:SupportTicket;admin?:boolean;busy:boolean;onReply:(body:string,close?:boolean)=>Promise<void>;onClose?:()=>void}){
  const [message,setMessage]=useState(''),[closeAfterReply,setCloseAfterReply]=useState(false);
  return <section className="support-thread" aria-label="Support conversation">
    <header className="support-thread-heading"><div><h2>{ticket.subject}</h2><p>{supportCategories.find(([id])=>id===ticket.category)?.[1]||ticket.category} · {statusLabel(ticket)}</p></div>{onClose&&ticket.category!=='intimate_image'&&ticket.status!=='closed'&&<button className="button secondary small-button" disabled={busy} onClick={onClose}>Close request</button>}</header>
    <p className="settings-note">Reference: {ticket.id}</p>{ticket.category==='intimate_image'&&<div className="support-removal-notice"><strong>Intimate-image removal</strong>{ticket.responseDueAt&&<p>Removal review deadline: {date(ticket.responseDueAt)}</p>}{ticket.removalNotice&&<><p>Location: {ticket.removalNotice.location}</p><p>Contact: {ticket.removalNotice.contact}</p><p>Signed: {ticket.removalNotice.signature}</p><p>Submitted with good-faith and authorization confirmations.</p></>}</div>}<div className="support-messages">{ticket.messages.map(item=><article className={`support-message ${item.sender==='admin'?'team-message':''}`} key={item.id}><header><strong>{item.sender==='admin'?'Rebur':admin?(ticket.username?'@'+ticket.username:'Guest'):'You'}</strong><time dateTime={item.createdAt}>{date(item.createdAt)}</time></header><p>{item.body}</p></article>)}</div>
    <form className="stack-form support-reply" onSubmit={async event=>{event.preventDefault();if(!message.trim()||busy)return;try{await onReply(message.trim(),closeAfterReply);setMessage('');}catch{/* Parent keeps the message and displays the error. */}}}>
      <label>{admin?'Reply to this request':'Add a message'}<textarea aria-label={admin?'Support reply':'Support message'} value={message} onChange={event=>setMessage(event.target.value)} maxLength={4000} rows={3} required disabled={busy}/></label>
      {admin&&ticket.category==='intimate_image'&&<label className="support-confirmation"><input type="checkbox" checked={closeAfterReply} onChange={event=>setCloseAfterReply(event.target.checked)}/>Close this request with the reason given in my response</label>}<button className="button primary" disabled={busy||!message.trim()}><Send size={15}/>{busy?'Sending…':admin?'Send reply':'Send message'}</button>
    </form>
  </section>;
}

export function ContactSupport({accountId,localTickets,onLocalTicket,actionStore,onActionError}:{accountId:string|null;localTickets:SupportTicket[];onLocalTicket:(ticket:SupportTicket)=>void;actionStore:AppActionStore;onActionError:(error:Error,retry?:()=>void)=>void}){
  const local=isLocalMode(),owner=accountId||'local-guest';
  const [removalNotice,setRemovalNotice]=useState<RemovalNotice>({...emptyNotice});
  const supportActions=supportActionsFor(actionStore,owner),setRemote=supportActions.update;
  const remote=localTickets.filter(ticket=>ticket.localOwner===owner);
  const aliases=useRef(new Map<string,string>());

  const [selected,setSelected]=useState<string|null>(null),[composing,setComposing]=useState(false);
  const ticketId=(id:string)=>aliases.current.get(id)||id;
  const ticketKey=(id:string)=>[...aliases.current].find(([,value])=>value===id)?.[0]||id;
  const failure=(reason:Error,retry:()=>void)=>onActionError(reason,retry);
  const [subject,setSubject]=useState(''),[category,setCategory]=useState('help'),[message,setMessage]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(!local);
  const busyRef=useRef(false);
  const whileBusy=async<T,>(operation:()=>Promise<T>):Promise<T|null>=>{
    if(busyRef.current)return null;
    busyRef.current=true;setBusy(true);
    try{return await operation();}
    finally{busyRef.current=false;setBusy(false);}
  };
  const rows=local?localTickets.filter(ticket=>ticket.localOwner===owner):remote;
  const chosen=rows.find(ticket=>ticket.id===selected);
  const load=useCallback(async(signal?:AbortSignal)=>{if(local)return;setLoading(true);const revision=supportActions.getRevision();try{const result=await request('/api/support',{signal});if(!signal?.aborted&&supportActions.getRevision()===revision){setRemote(result.tickets||[]);setError('');}}catch(reason){if(!signal?.aborted)setError(reason instanceof Error?reason.message:'Could not load support requests.');}finally{if(!signal?.aborted)setLoading(false);}},[local,accountId]);
  useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[load]);
  const send=async(event:FormEvent)=>{
    event.preventDefault();if(busyRef.current)return;setError('');setNotice('');
    const now=new Date().toISOString(),ticket:SupportTicket={id:crypto.randomUUID(),localOwner:owner,subject:subject.trim(),category,...(category==='intimate_image'?{removalNotice,responseDueAt:new Date(Date.now()+48*60*60*1000).toISOString()}:{}),status:'open',createdAt:now,updatedAt:now,messages:[{id:crypto.randomUUID(),sender:'user',body:message.trim(),createdAt:now}]};
    const payload={id:ticket.id,messageId:ticket.messages[0].id,subject:ticket.subject,category,message:message.trim(),...(category==='intimate_image'?{removalNotice}:{})};
    const attempt=()=>supportActions.run({key:accountId?'support:'+ticket.id:'support:guest',apply:current=>[ticket,...current.filter(item=>item.id!==ticket.id)],send:async signal=>{const result=await request('/api/support',{method:'POST',body:JSON.stringify(payload),signal});if(!result.tickets?.some((item:SupportTicket)=>item.id===result.ticketId))throw new Error('Could not confirm your request.');return result;},
      commit:(current,result)=>{aliases.current.set(ticket.id,result.ticketId);const saved=(result.tickets as SupportTicket[]).find(item=>item.id===result.ticketId);return [saved!,...current.filter(item=>item.id!==ticket.id&&item.id!==result.ticketId)];},
      success:result=>setSelected(current=>current===ticket.id?result.ticketId:current),failure:error=>failure(error,()=>{setComposing(false);void whileBusy(attempt).then(result=>{if(!result?.ok)setComposing(true);});})});
    try{
      const result=await whileBusy(async()=>{
        setSelected(ticket.id);setComposing(false);
        if(local){onLocalTicket(ticket);setNotice('Test request saved in this browser. It was not sent to Rebur.');return {ok:true as const};}
        return attempt();
      });
      if(!result)return;
      if(!result.ok){setComposing(true);setError(result.error.message);return;}
      setSubject('');setMessage('');setRemovalNotice({...emptyNotice});
    }catch(reason){
      setComposing(true);setError(reason instanceof Error?reason.message:'Could not send your support request.');
    }
  };
  const reply=async(body:string)=>{
    if(!chosen)return;if(busyRef.current)throw new Error('A support message is already being sent.');setError('');
    const now=new Date().toISOString(),id=crypto.randomUUID(),target=chosen.id;
    const add=(ticket:SupportTicket):SupportTicket=>({...ticket,status:'open',updatedAt:now,messages:[...ticket.messages,{id,sender:'user',body,createdAt:now}]});
    if(local){await whileBusy(async()=>{onLocalTicket(add(chosen));});return;}
    const attempt=()=>supportActions.run({key:'support:'+ticketKey(target),after:accountId?[]:['support:guest'],apply:current=>current.map(ticket=>ticket.id===ticketId(target)?add(ticket):ticket),
      send:signal=>request('/api/support/'+ticketId(target),{method:'POST',body:JSON.stringify({message:body,messageId:id}),signal}),
      commit:(current,result)=>{const updated=(result.tickets as SupportTicket[]).find(ticket=>ticket.id===ticketId(target));return current.map(ticket=>ticket.id===ticketId(target)&&updated?updated:ticket);},
      failure:error=>failure(error,()=>{void whileBusy(attempt);})});
    try{
      const result=await whileBusy(attempt);
      if(!result)throw new Error('A support message is already being sent.');
      if(!result.ok)throw result.error;
    }catch(reason){
      const failureReason=reason instanceof Error?reason:new Error('Could not send your support message.');
      setError(failureReason.message);throw failureReason;
    }
  };
  return <div className="support-contact">
    <p className="settings-section-intro">Contact Rebur about your account, privacy, safety, or a question about our Terms. Send a request and read replies here in the app.</p>
    {local?<p className="settings-note">Local preview: requests stay in this browser and do not reach the admin inbox.</p>:!accountId&&<p className="settings-note">You can contact us without signing in. Guest access lasts 30 days in this browser. Return here to read replies; clearing cookies removes access to guest requests.</p>}
    <div className="support-removal-notice"><strong>Intimate images shared without consent?</strong><p>You or an authorized representative can request removal, including for AI-generated images, without an account. Do not upload the images again.</p><button className="text-action" onClick={()=>{setCategory('intimate_image');setSelected(null);setComposing(true);setSubject('Intimate-image removal request');}}>Request intimate-image removal<ArrowRight size={15}/></button></div><p className="settings-note">Do not include passwords, sign-in codes, or payment details.</p>
    {notice&&<p className="support-notice" role="status">{notice}</p>}{error&&<p className="form-error" role="alert">{error}</p>}
    <div className="support-toolbar">{(chosen||composing)&&<button type="button" className="text-action" onClick={()=>{setSelected(null);setComposing(false);setNotice('');}}><ArrowLeft size={15}/>Your requests</button>}{rows.length>0&&<button className="button secondary small-button" onClick={()=>{setSelected(null);setComposing(true);setNotice('');}}><Plus size={15}/>New request</button>}{!local&&<button type="button" className="text-action" disabled={loading} onClick={()=>void load()}><RefreshCw size={14}/>Refresh</button>}</div>
    {loading&&<p className="settings-note" role="status">Loading requests…</p>}
    {chosen?<Thread key={chosen.id} ticket={chosen} busy={busy} onReply={reply}/>:composing||(!loading&&!rows.length)?<form className="stack-form support-form" onSubmit={send}>
      <label>Topic<select value={category} onChange={event=>setCategory(event.target.value)} disabled={busy}>{supportCategories.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label>Subject<input value={subject} onChange={event=>setSubject(event.target.value)} maxLength={120} required disabled={busy}/></label>
      {category==='intimate_image'&&<><label>Content location<textarea value={removalNotice.location} onChange={event=>setRemovalNotice(value=>({...value,location:event.target.value}))} maxLength={2000} rows={2} placeholder="Links or enough detail to locate the content on Rebur" required disabled={busy}/></label><label>Contact information<input value={removalNotice.contact} onChange={event=>setRemovalNotice(value=>({...value,contact:event.target.value}))} maxLength={254} placeholder="An email or other way to contact you" required disabled={busy}/></label><label>Electronic signature<input value={removalNotice.signature} onChange={event=>setRemovalNotice(value=>({...value,signature:event.target.value}))} maxLength={200} placeholder="Type your full name" required disabled={busy}/></label><label className="support-confirmation"><input type="checkbox" checked={removalNotice.goodFaith} onChange={event=>setRemovalNotice(value=>({...value,goodFaith:event.target.checked}))} required disabled={busy}/>I believe in good faith that the identified intimate content was shared without the depicted person's consent.</label><label className="support-confirmation"><input type="checkbox" checked={removalNotice.authorized} onChange={event=>setRemovalNotice(value=>({...value,authorized:event.target.checked}))} required disabled={busy}/>I am the person depicted or their authorized representative.</label></>}<label>{category==='intimate_image'?'Briefly explain the lack of consent':'How can we help?'}<textarea value={message} onChange={event=>setMessage(event.target.value)} maxLength={4000} rows={5} required disabled={busy}/></label>
      <button className="button primary" disabled={busy||!subject.trim()||!message.trim()}>{busy?'Sending…':'Send request'}<ArrowRight size={15}/></button>
    </form>:<div className="support-list">{rows.map(ticket=><button className="support-list-item" key={ticket.id} onClick={()=>{setSelected(ticket.id);setNotice('');}}><span><strong>{ticket.subject}</strong><small>{statusLabel(ticket)} · {date(ticket.updatedAt)}</small></span><ArrowRight size={16}/></button>)}</div>}
  </div>;
}

export function HelpFaq(){
  const href=(path:string)=>`${isLocalMode()?'/local':''}${path}`;
  return <section className="help-faq" aria-labelledby="help-faq-heading">
    <h2 id="help-faq-heading">Frequently asked questions</h2>
    <details><summary>How do I join or reset my password?</summary><p>Use Join to request account access. If you already have an account, choose Forgot password? on the sign-in form and follow the email instructions.</p></details>
    <details><summary>How do I contact Rebur and read replies?</summary><p>Send a request using the form below. You can sign in or submit as a guest. Guest requests can be reopened in this browser for 30 days; clearing its cookies removes access.</p></details>
    <details><summary>How do I make a privacy or account-deletion request?</summary><p>Choose the privacy or deletion topic in the form below and describe your request. See the <a href={href('/privacy')}>Privacy Policy</a> for information about your choices.</p></details>
    <details><summary>How do I report a safety issue or request image removal?</summary><p>Choose the matching topic in the form below. You can submit an intimate-image removal request without signing in; do not upload the image again.</p></details>
    <details><summary>Where can I read Rebur’s rules and terms?</summary><p>Read the <a href={href('/guidelines')}>Community Guidelines</a>, <a href={href('/terms')}>Terms of Service</a>, and <a href={href('/privacy')}>Privacy Policy</a>.</p></details>
    <details><summary>Why can’t I open Settings?</summary><p>Settings are available after you sign in. Public information and help are available without an account.</p></details>
  </section>;
}

export function AdminSupport({refreshToken}:{refreshToken:number}){
  const [contentId,setContentId]=useState(''),[validRequest,setValidRequest]=useState(false);
  const [rows,setRows]=useState<SupportTicket[]>([]),[selected,setSelected]=useState<string|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const load=useCallback(async(signal?:AbortSignal)=>{setLoading(true);try{const result=await request('/api/admin/support',{signal});if(!signal?.aborted){setRows(result.tickets||[]);setError('');}}catch(reason){if(!signal?.aborted)setError(reason instanceof Error?reason.message:'Could not load requests.');}finally{if(!signal?.aborted)setLoading(false);}},[]);
  useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[load,refreshToken]);
  const chosen=rows.find(ticket=>ticket.id===selected);
  const update=async(message?:string,close=false)=>{if(!chosen)return;setBusy(true);setError('');try{await request('/api/admin/support/'+chosen.id,{method:'POST',body:JSON.stringify(message?{message,...(close?{status:'closed'}:{})}:{status:'closed'})});await load();}catch(reason){setError(reason instanceof Error?reason.message:'Could not update request.');throw reason;}finally{setBusy(false);}};
  return <div className="support-admin">{error&&<p role="alert" className="admin-error">{error}</p>}<div className="admin-columns"><section className="admin-panel"><div className="admin-panel-heading"><div><h2>Support requests</h2><p>Covered platforms have 48 hours to act on a valid intimate-image removal request.</p></div></div>{loading&&<FeedSkeleton/>}<div className="support-list">{rows.map(ticket=><button className={'support-list-item '+(selected===ticket.id?'selected':'')} key={ticket.id} onClick={()=>{setSelected(ticket.id);setContentId('');setValidRequest(false);}}><span><strong>{ticket.subject}</strong><small>{ticket.username?'@'+ticket.username:'Guest request'} · {statusLabel(ticket)} · {supportCategories.find(([id])=>id===ticket.category)?.[1]}</small></span><ArrowRight size={15}/></button>)}</div>{!loading&&!rows.length&&<p className="admin-hold-note">No support requests yet.</p>}</section><section className="admin-panel admin-detail">{chosen?<>{chosen.category==='intimate_image'&&chosen.status!=='closed'&&<form className="stack-form support-form" onSubmit={async event=>{event.preventDefault();setBusy(true);setError('');try{await request('/api/admin/support/'+chosen.id,{method:'POST',body:JSON.stringify({action:'remove_intimate_image',contentId:contentId.trim(),validRequestConfirmed:validRequest})});await load();setContentId('');setValidRequest(false);}catch(reason){setError(reason instanceof Error?reason.message:'Removal failed.');}finally{setBusy(false);}}}><strong>Urgent removal review</strong><p>Check the notice and locate the content. The 48 hours start when a valid request is received. This removes the entire affected post and known byte-identical copies, revokes serving copies, and blocks matching file hashes.</p><label>Post or media ID<input value={contentId} onChange={event=>setContentId(event.target.value)} required disabled={busy}/></label><label className="support-confirmation"><input type="checkbox" checked={validRequest} onChange={event=>setValidRequest(event.target.checked)} required disabled={busy}/>I verified this is a valid removal request and the ID identifies the reported content.</label><button className="button primary" disabled={busy||!validRequest||!contentId.trim()}>Remove content and known copies</button></form>}<Thread key={chosen.id} ticket={chosen} admin busy={busy} onReply={(body,close)=>update(body,close)} onClose={()=>void update().catch(()=>undefined)}/></>:<p className="admin-hold-note">Select a request to read it and reply in the app.</p>}</section></div></div>;
}
