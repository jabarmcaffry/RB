import {useEffect,useRef,useState} from 'react';
import {appFetch as fetch} from '../../shared/runtime/app-mode';
import type {PrivacyState} from '../../domain/privacy';

type Purpose='personalization'|'analytics';
export function PrivacyChoices({privacy,personalized,onPersonalize,onChange}:{privacy?:PrivacyState;personalized:boolean;onPersonalize:(enabled:boolean)=>void;onChange:(state:PrivacyState,purpose:Purpose,enabled:boolean)=>void}){
  const [notice,setNotice]=useState<Purpose|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [optimistic,setOptimistic]=useState<{purpose:Purpose;enabled:boolean}|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{if(notice)dialog.current?.showModal();},[notice]);
  if(!privacy)return <p className="settings-note" role="status">Loading activity choices…</p>;
  const change=async(purpose:Purpose,enabled:boolean)=>{
    if(busy)return;setBusy(true);setError('');setNotice(null);setOptimistic({purpose,enabled});
    try{
      const response=await fetch('/api/account/privacy',{method:'PATCH',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({purpose,enabled,noticeVersion:privacy.noticeVersion,confirmed:enabled})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not save your activity choice.');
      onChange(result,purpose,enabled);
    }catch(error){setError(error instanceof Error?error.message:'Could not save your activity choice.');}
    finally{setBusy(false);setOptimistic(null);}
  };
  const personalBlocked=['parent_required','location_unknown'].includes(privacy.personalizationReason||'');
  const personalDescription=privacy.personalizationReason==='parent_required'
    ?'Personalized recommendations need verified parental permission for this account. Search and posts remain available.'
    :privacy.personalizationReason==='location_unknown'?'We need to confirm your region before enabling interest-based recommendations. Search and posts remain available.'
    :'Use your in-app activity to rank posts in For You.';
  const toggle=(label:string,checked:boolean,action:(value:boolean)=>void)=><label className="preference-switch"><input type="checkbox" role="switch" aria-label={label} checked={optimistic&&(label==='Optional activity analytics')===(optimistic.purpose==='analytics')?optimistic.enabled:checked} aria-busy={busy} onChange={event=>action(event.target.checked)}/><span aria-hidden="true"/></label>;
  return <>
    <div className="preference-row"><span><strong>Personalized For You feed</strong><small>{personalDescription}</small></span>{!personalBlocked&&toggle('Personalized For You feed',personalized,value=>{setError('');if(value&&privacy.requiresConsent)setNotice('personalization');else if(privacy.requiresConsent)void change('personalization',false);else onPersonalize(value);})}</div>
    <div className="preference-row"><span><strong>Optional activity analytics</strong><small>Save reading and viewing activity to measure and improve Rebur and provide summary statistics to creators. You can turn this off.</small></span>{toggle('Optional activity analytics',privacy.analyticsAllowed,value=>{setError('');if(value&&privacy.requiresConsent)setNotice('analytics');else void change('analytics',value);})}</div>
    {error&&!notice&&<p className="settings-note" role="alert">{error}</p>}
    {notice&&<dialog ref={dialog} className="privacy-choice-dialog" aria-labelledby="privacy-choice-title" onCancel={event=>{event.preventDefault();if(!busy)setNotice(null);}}>
      <div className="dialog-inner">
        <h2 id="privacy-choice-title">{notice==='personalization'?'Allow personalized recommendations?':'Allow optional activity analytics?'}</h2>
        <p>{notice==='personalization'?'Rebur will save which posts you view, open, and read, including reading and viewing time, to learn your interests and personalize For You.':'Rebur will save which posts you view, open, and read, including reading and viewing time, to measure and improve the service and give creators summary statistics. These summaries can include search terms that led to their posts.'}</p>
        <p>This activity is not necessary to use Rebur. You can browse and post without it, and turn it off here at any time. Turning it off clears the activity stored for this purpose. Your posts, likes, and follows stay.</p>
        {error&&<p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button className="button primary" disabled={busy} onClick={()=>setNotice(null)}>Keep off</button><button className="button secondary" disabled={busy} onClick={()=>void change(notice,true)}>{busy?'Saving…':'Allow'}</button></div>
      </div>
    </dialog>}
  </>;
}
