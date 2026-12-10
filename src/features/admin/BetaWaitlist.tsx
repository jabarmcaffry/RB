import {BetaAccessCodes,BetaReferralReview} from './BetaInvitations';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Search,X} from 'lucide-react';

type Entry={id:string;username:string;name:string;email:string;email_verified_at:string|null;created_at:string;beta_access:'pending'|'approved';status:string;referral_count:number};
async function request(path:string,init?:RequestInit){
  const response=await fetch(path,{credentials:'same-origin',...init,headers:{...(init?.body?{'content-type':'application/json'}:{}),...init?.headers}});
  const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not update the beta waitlist.');return result;
}
export function BetaWaitlist({refreshToken=0}:{refreshToken?:number}){
  const [view,setView]=useState<'people'|'codes'|'referrals'>('people');
  const [tab,setTab]=useState<'pending'|'approved'>('pending'),[query,setQuery]=useState(''),[filter,setFilter]=useState('');
  const [rows,setRows]=useState<Entry[]>([]),[counts,setCounts]=useState({pending:0,approved:0}),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const page=useRef(0);const [hasMore,setHasMore]=useState(false);
  const readSequence=useRef(0);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[selected,setSelected]=useState<Entry|null>(null),[reason,setReason]=useState('');
  const load=useCallback(async(signal?:AbortSignal,more=false)=>{
    const nextPage=more?page.current+1:0,sequence=++readSequence.current;
    setLoading(true);try{const result=await request('/api/admin/beta-waitlist?'+new URLSearchParams({status:tab,q:filter,page:String(nextPage)}),{signal});if(!signal?.aborted&&sequence===readSequence.current){setRows(current=>more?[...new Map([...current,...result.accounts].map(row=>[row.id,row])).values()]:result.accounts);page.current=nextPage;setHasMore(!!result.hasMore);setCounts(result.counts);setError('');}}
    catch(error){if(!signal?.aborted&&sequence===readSequence.current)setError(error instanceof Error?error.message:'Could not load the waitlist.');}finally{if(!signal?.aborted&&sequence===readSequence.current)setLoading(false);}
  },[tab,filter]);
  useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[load,refreshToken]);
  const decide=async()=>{
    if(!selected||busy||!reason.trim())return;setBusy(true);setError('');
    try{const result=await request(`/api/admin/beta-waitlist/${selected.id}/${selected.beta_access==='pending'?'approve':'revoke'}`,{method:'POST',body:JSON.stringify({reason})});setSelected(null);setNotice(result.message);await load();}
    catch(error){setError(error instanceof Error?error.message:'Could not update beta access.');}finally{setBusy(false);}
  };
  return <div className="admin-beta-waitlist">
    <div className="admin-beta-tabs" role="group" aria-label="Beta management">{(['people','codes','referrals'] as const).map(value=><button type="button" className={'admin-button '+(view===value?'primary':'secondary')} aria-pressed={view===value} key={value} onClick={()=>setView(value)}>{value==='people'?'People':value==='codes'?'Access codes':'Referral review'}</button>)}</div>
    {view==='codes'?<BetaAccessCodes/>:view==='referrals'?<BetaReferralReview/>:<><div className="admin-beta-summary"><span><strong>{counts.pending.toLocaleString()}</strong> Waiting</span><span><strong>{counts.approved.toLocaleString()}</strong> Approved</span></div>
    <section className="admin-panel"><p className="admin-hold-note">Priority is based on qualified referrals, then signup date.</p>
      <div className="admin-beta-toolbar"><div role="group" aria-label="Beta access filter">{(['pending','approved'] as const).map(value=><button type="button" className={'admin-button '+(tab===value?'primary':'secondary')} key={value} aria-pressed={tab===value} onClick={()=>{setTab(value);setNotice('');}}>{value==='pending'?'Waitlist':'Approved'}</button>)}</div><form onSubmit={event=>{event.preventDefault();setFilter(query.trim());}}><label className="sr-only" htmlFor="beta-search">Search username or email</label><input id="beta-search" value={query} onChange={event=>setQuery(event.target.value)} maxLength={254} placeholder="Username or email"/><button className="admin-button secondary" aria-label="Search beta registrations"><Search size={16}/></button></form></div>
      {notice&&<p className="admin-beta-notice" role="status">{notice}</p>}{error&&<p className="admin-error" role="alert">{error}</p>}
      {loading?<p role="status" className="admin-hold-note">Loading registrations…</p>:rows.length?rows.map(row=><article className="admin-list-row admin-beta-row" key={row.id}><div><strong>{row.name} · @{row.username}</strong><small>{row.email}</small><small>{Number(row.referral_count||0).toLocaleString()} qualified referrals</small><small>{row.email_verified_at?'Email verified':'Email not yet verified'} · {new Date(row.created_at).toLocaleDateString()}{!['active','warned'].includes(row.status)?' · '+row.status:''}</small></div><button className={'admin-button '+(tab==='pending'?'primary':'secondary')} disabled={busy||tab==='pending'&&(!row.email_verified_at||!['active','warned'].includes(row.status))} onClick={()=>{setSelected(row);setReason(tab==='pending'?'Invited to Rebur beta.':'Beta access returned to the waitlist.');}}>{tab==='pending'?'Approve access':'Return to waitlist'}</button></article>):<p className="admin-hold-note">{filter?'No matching registrations.':tab==='pending'?'No one is waiting for access.':'No accounts have beta access yet.'}</p>}
      {!loading&&hasMore&&<button type="button" className="admin-button secondary" onClick={()=>void load(undefined,true)}>Load more registrations</button>}
    </section>
    </>}{selected&&<div className="admin-modal-backdrop"><section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="beta-action-title"><button className="admin-modal-close" aria-label="Close beta decision" disabled={busy} onClick={()=>setSelected(null)}><X size={18}/></button><span className="admin-eyebrow">BETA ACCESS</span><h2 id="beta-action-title">{selected.beta_access==='pending'?'Approve':'Return to waitlist:'} @{selected.username}</h2><p>{selected.email}</p><p>{selected.beta_access==='pending'?'This enables full account features and sends an invitation email.':'This ends public-app sessions and disables account features. Guest browsing remains available.'}</p><form onSubmit={event=>{event.preventDefault();void decide();}}><label>Reason<textarea autoFocus value={reason} onChange={event=>setReason(event.target.value)} maxLength={2000} rows={3} required disabled={busy}/></label>{error&&<p className="admin-error" role="alert">{error}</p>}<div className="admin-modal-actions"><button type="button" className="admin-button secondary" disabled={busy} onClick={()=>setSelected(null)}>Cancel</button><button className="admin-button primary" disabled={busy||!reason.trim()}>{busy?'Saving…':selected.beta_access==='pending'?'Approve access':'Return to waitlist'}</button></div></form></section></div>}
  </div>;
}
