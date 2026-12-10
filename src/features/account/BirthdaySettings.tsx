import type {PrivacyState} from '../../domain/privacy';
import {useEffect,useId,useState,type FormEvent} from 'react';
import {appFetch as fetch,isLocalMode} from '../../shared/runtime/app-mode';

type BirthdayDetails={birthday:string|null;canCorrect:boolean;activityRestricted:boolean;autoplayRestricted:boolean};

export function BirthdaySettings({onAgeRestrictionsChange}:{onAgeRestrictionsChange?:(activityRestricted:boolean,autoplayRestricted:boolean,privacy?:PrivacyState)=>void}={}){
  const id=useId();
  const [details,setDetails]=useState<BirthdayDetails|null>(null);
  const [birthday,setBirthday]=useState('');
  const [password,setPassword]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [saved,setSaved]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      try{
        const response=await fetch('/api/auth/birthday',{credentials:'same-origin',signal:controller.signal});
        const result=await response.json();
        if(!response.ok)throw new Error(result.error||'Could not load your birthday.');
        if(!controller.signal.aborted){setDetails(result);setBirthday(result.birthday||'');}
      }catch(error){
        if(!controller.signal.aborted)setError(error instanceof Error?error.message:'Could not load your birthday.');
      }
    }
    void load();
    return()=>controller.abort();
  },[]);

  async function save(event:FormEvent){
    event.preventDefault();
    if(busy||!details?.canCorrect||birthday===details.birthday)return;
    setBusy(true);setError('');setSaved(false);
    try{
      const response=await fetch('/api/auth/birthday',{
        method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({birthday,password}),
      });
      const result=await response.json();
      if(result.code==='account_age_restricted'){
        window.location.replace(`${isLocalMode()?'/local':''}/help?account=age-restricted`);
        return;
      }
      if(!response.ok){
        if(result.code==='birthday_support_required')setDetails({...details,canCorrect:false});
        throw new Error(result.error||'Could not save your birthday.');
      }
      setDetails(result);setBirthday(result.birthday||'');setSaved(true);
      onAgeRestrictionsChange?.(result.activityRestricted===true,result.autoplayRestricted===true,result);
    }catch(error){setError(error instanceof Error?error.message:'Could not save your birthday.');}
    finally{setPassword('');setBusy(false);}
  }

  return <form className="account-fields birthday-settings" onSubmit={save}>
    {!details&&!error&&<p role="status" className="settings-note">Loading birthday…</p>}
    {details&&<>
      <div className="account-field">
        <label htmlFor={`${id}-birthday`}>Birthday</label>
        <input id={`${id}-birthday`} type="date" autoComplete="bday" value={birthday} readOnly={!details.canCorrect} disabled={busy} required onChange={event=>{setBirthday(event.target.value);setSaved(false);}}/>
        <small>{details.canCorrect?'Your birthday is private. You can correct it once after it’s first saved.':<>Need to change it again? <a href={`${isLocalMode()?'/local':''}/help`}>Contact support</a>.</>}</small>
      </div>
      {details.canCorrect&&<>
        <div className="account-field">
          <label htmlFor={`${id}-password`}>Current password</label>
          <input id={`${id}-password`} type="password" autoComplete="current-password" value={password} maxLength={128} required disabled={busy} onChange={event=>setPassword(event.target.value)}/>
        </div>
        <button className="button secondary small-button" disabled={busy||!birthday||birthday===details.birthday||!password}>{busy?'Saving…':'Save birthday'}</button>
      </>}
    </>}
    {error&&<p className="account-feedback error" role="alert">{error}</p>}
    {saved&&<p className="account-feedback" role="status">Birthday saved.</p>}
  </form>;
}
