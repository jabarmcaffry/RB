import {useCallback,useEffect,useState,type FormEvent} from 'react';
import {ArrowLeft,ArrowRight,Plus,RefreshCw,Send} from 'lucide-react';
import {appFetch,isLocalMode} from './app-mode';
import {supportCategories,type SupportTicket,type RemovalNotice} from './support-model';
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

export function ContactSupport({accountId,localTickets,onLocalTicket}:{accountId:string|null;localTickets:SupportTicket[];onLocalTicket:(ticket:SupportTicket)=>void}){
  const local=isLocalMode(),owner=accountId||'local-guest';
  const [removalNotice,setRemovalNotice]=useState<RemovalNotice>({...emptyNotice});
  const [remote,setRemote]=useState<SupportTicket[]>([]),[selected,setSelected]=useState<string|null>(null),[composing,setComposing]=useState(false);
  const [subject,setSubject]=useState(''),[category,setCategory]=useState('help'),[message,setMessage]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(!local);
  const rows=local?localTickets.filter(ticket=>ticket.localOwner===owner):remote;
  const chosen=rows.find(ticket=>ticket.id===selected);
  const load=useCallback(async(signal?:AbortSignal)=>{if(local)return;setLoading(true);try{const result=await request('/api/support',{signal});if(!signal?.aborted){setRemote(result.tickets||[]);setError('');}}catch(reason){if(!signal?.aborted)setError(reason instanceof Error?reason.message:'Could not load support requests.');}finally{if(!signal?.aborted)setLoading(false);}},[local,accountId]);
  useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[load]);
  const send=async(event:FormEvent)=>{
    event.preventDefault();if(busy)return;setBusy(true);setError('');setNotice('');
    try{
      if(local){const now=new Date().toISOString(),ticket:SupportTicket={id:crypto.randomUUID(),localOwner:owner,subject:subject.trim(),category,...(category==='intimate_image'?{removalNotice,responseDueAt:new Date(Date.now()+48*60*60*1000).toISOString()}:{}),status:'open',createdAt:now,updatedAt:now,messages:[{id:crypto.randomUUID(),sender:'user',body:message.trim(),createdAt:now}]};onLocalTicket(ticket);setSelected(ticket.id);setNotice('Test request saved in this browser. It was not sent to Rebur.');}
      else{const result=await request('/api/support',{method:'POST',body:JSON.stringify({subject,category,message,...(category==='intimate_image'?{removalNotice}:{})})});setRemote(result.tickets);setSelected(result.ticketId);setNotice('Your request was sent to Rebur. Replies will appear here.');}
      setComposing(false);setSubject('');setMessage('');setRemovalNotice({...emptyNotice});
    }catch(reason){setError(reason instanceof Error?reason.message:'Could not send your request.');}finally{setBusy(false);}
  };
  const reply=async(body:string)=>{
    if(!chosen)return;setBusy(true);setError('');
    try{
      if(local){const now=new Date().toISOString();onLocalTicket({...chosen,status:'open',updatedAt:now,messages:[...chosen.messages,{id:crypto.randomUUID(),sender:'user',body,createdAt:now}]});}
      else{const result=await request('/api/support/'+chosen.id,{method:'POST',body:JSON.stringify({message:body})});setRemote(result.tickets);}
    }catch(reason){setError(reason instanceof Error?reason.message:'Could not send your message.');throw reason;}finally{setBusy(false);}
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

export function AdminSupport({refreshToken}:{refreshToken:number}){
  const [contentId,setContentId]=useState(''),[validRequest,setValidRequest]=useState(false);
  const [rows,setRows]=useState<SupportTicket[]>([]),[selected,setSelected]=useState<string|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const load=useCallback(async(signal?:AbortSignal)=>{setLoading(true);try{const result=await request('/api/admin/support',{signal});if(!signal?.aborted){setRows(result.tickets||[]);setError('');}}catch(reason){if(!signal?.aborted)setError(reason instanceof Error?reason.message:'Could not load requests.');}finally{if(!signal?.aborted)setLoading(false);}},[]);
  useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[load,refreshToken]);
  const chosen=rows.find(ticket=>ticket.id===selected);
  const update=async(message?:string,close=false)=>{if(!chosen)return;setBusy(true);setError('');try{await request('/api/admin/support/'+chosen.id,{method:'POST',body:JSON.stringify(message?{message,...(close?{status:'closed'}:{})}:{status:'closed'})});await load();}catch(reason){setError(reason instanceof Error?reason.message:'Could not update request.');throw reason;}finally{setBusy(false);}};
  return <div className="support-admin">{error&&<p role="alert" className="admin-error">{error}</p>}<div className="admin-columns"><section className="admin-panel"><div className="admin-panel-heading"><h2>Support requests</h2></div>{loading&&<p role="status">Loading requests…</p>}<div className="support-list">{rows.map(ticket=><button className={'support-list-item '+(selected===ticket.id?'selected':'')} key={ticket.id} onClick={()=>{setSelected(ticket.id);setContentId('');setValidRequest(false);}}><span><strong>{ticket.subject}</strong><small>{ticket.username?'@'+ticket.username:'Guest request'} · {statusLabel(ticket)} · {supportCategories.find(([id])=>id===ticket.category)?.[1]}</small></span><ArrowRight size={15}/></button>)}</div>{!loading&&!rows.length&&<p className="admin-hold-note">No support requests yet.</p>}</section><section className="admin-panel admin-detail">{chosen?<>{chosen.category==='intimate_image'&&chosen.status!=='closed'&&<form className="stack-form support-form" onSubmit={async event=>{event.preventDefault();setBusy(true);setError('');try{await request('/api/admin/support/'+chosen.id,{method:'POST',body:JSON.stringify({action:'remove_intimate_image',contentId:contentId.trim(),validRequestConfirmed:validRequest})});await load();setContentId('');setValidRequest(false);}catch(reason){setError(reason instanceof Error?reason.message:'Removal failed.');}finally{setBusy(false);}}}><strong>Urgent removal review</strong><p>Check the notice and locate the content. A valid request requires removal within 48 hours. This removes the entire affected post and known byte-identical copies, revokes serving copies, and blocks matching file hashes.</p><label>Post or media ID<input value={contentId} onChange={event=>setContentId(event.target.value)} required disabled={busy}/></label><label className="support-confirmation"><input type="checkbox" checked={validRequest} onChange={event=>setValidRequest(event.target.checked)} required disabled={busy}/>I verified this is a valid removal request and the ID identifies the reported content.</label><button className="button primary" disabled={busy||!validRequest||!contentId.trim()}>Remove content and known copies</button></form>}<Thread key={chosen.id} ticket={chosen} admin busy={busy} onReply={(body,close)=>update(body,close)} onClose={()=>void update().catch(()=>undefined)}/></>:<p className="admin-hold-note">Select a request to read it and reply in the app.</p>}</section></div></div>;
}
