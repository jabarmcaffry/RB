import {useState,type FormEvent} from 'react';
import {appFetch as fetch} from '../../shared/runtime/app-mode';

type DeletionRequest={requestedAt:string;scheduledFor:string};
type Feedback={message:string;error?:boolean};

async function submit(path:string,method:string,body:Record<string,string>){
  const response=await fetch(path,{method,credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||'Could not update account security.');
  return result;
}

export function AccountSecuritySettings({enabled,email}:{enabled:boolean;email?:string}){
  const [emailOpen,setEmailOpen]=useState(false),[passwordOpen,setPasswordOpen]=useState(false);
  const [emailFeedback,setEmailFeedback]=useState<Feedback|null>(null),[passwordFeedback,setPasswordFeedback]=useState<Feedback|null>(null);
  const [emailBusy,setEmailBusy]=useState(false),[passwordBusy,setPasswordBusy]=useState(false);
  if(!enabled)return null;
  const changeEmail=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();setEmailFeedback(null);setEmailBusy(true);
    const form=new FormData(event.currentTarget);
    try{
      const result=await submit('/api/auth/email-change','POST',{email:String(form.get('email')||''),password:String(form.get('password')||'')});
      setEmailFeedback({message:result.message||'Check the new address for a confirmation link.'});
      event.currentTarget.reset();
    }catch(error){setEmailFeedback({message:error instanceof Error?error.message:'Could not request an email change.',error:true});}
    finally{setEmailBusy(false);}
  };
  const changePassword=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();setPasswordFeedback(null);setPasswordBusy(true);
    const form=new FormData(event.currentTarget),newPassword=String(form.get('newPassword')||'');
    if(newPassword!==String(form.get('confirmPassword')||'')){setPasswordFeedback({message:'The new passwords do not match.',error:true});setPasswordBusy(false);return;}
    try{
      await submit('/api/auth/password/change','POST',{currentPassword:String(form.get('currentPassword')||''),newPassword});
      setPasswordFeedback({message:'Your password has been changed. Other signed-in sessions were ended.'});
      event.currentTarget.reset();
    }catch(error){setPasswordFeedback({message:error instanceof Error?error.message:'Could not change your password.',error:true});}
    finally{setPasswordBusy(false);}
  };
  return <section className="account-security-settings" aria-label="Account security">
    <h3>Account access</h3>
    <div className="preference-row">
      <span><strong>Email address</strong><small>{email||'Your verified sign-in email'}</small></span>
      <button type="button" className="button secondary small-button" aria-expanded={emailOpen} onClick={()=>{setEmailOpen(value=>!value);setEmailFeedback(null);}}>{emailOpen?'Close':'Change'}</button>
    </div>
    {emailOpen&&<form className="account-security-form" onSubmit={event=>void changeEmail(event)}>
      <label><span>New email</span><input type="email" name="email" required maxLength={254} autoComplete="email"/></label>
      <label><span>Current password</span><input type="password" name="password" required maxLength={128} autoComplete="current-password"/></label>
      <p className="settings-note">We will send a confirmation link to the new address. Your current email stays active until you confirm it.</p>
      <button className="button primary small-button" disabled={emailBusy}>{emailBusy?'Sending…':'Send confirmation'}</button>
      {emailFeedback&&<p className={emailFeedback.error?'settings-note account-security-error':'settings-note'} role={emailFeedback.error?'alert':'status'}>{emailFeedback.message}</p>}
    </form>}
    <div className="preference-row">
      <span><strong>Password</strong><small>Change the password used to sign in.</small></span>
      <button type="button" className="button secondary small-button" aria-expanded={passwordOpen} onClick={()=>{setPasswordOpen(value=>!value);setPasswordFeedback(null);}}>{passwordOpen?'Close':'Change'}</button>
    </div>
    {passwordOpen&&<form className="account-security-form" onSubmit={event=>void changePassword(event)}>
      <label><span>Current password</span><input type="password" name="currentPassword" required maxLength={128} autoComplete="current-password"/></label>
      <label><span>New password</span><input type="password" name="newPassword" required minLength={12} maxLength={128} autoComplete="new-password"/></label>
      <label><span>Confirm new password</span><input type="password" name="confirmPassword" required minLength={12} maxLength={128} autoComplete="new-password"/></label>
      <p className="settings-note">Use a new password with at least 12 characters.</p>
      <button className="button primary small-button" disabled={passwordBusy}>{passwordBusy?'Changing…':'Change password'}</button>
      {passwordFeedback&&<p className={passwordFeedback.error?'settings-note account-security-error':'settings-note'} role={passwordFeedback.error?'alert':'status'}>{passwordFeedback.message}</p>}
    </form>}
  </section>;
}

export function AccountDeletionSettings({enabled,deletion:initialDeletion}:{enabled:boolean;deletion?:DeletionRequest|null}){
  const [deletionOpen,setDeletionOpen]=useState(false);
  const [deletion,setDeletion]=useState<DeletionRequest|null|undefined>(initialDeletion);
  const [deletionFeedback,setDeletionFeedback]=useState<Feedback|null>(null);
  const [deletionBusy,setDeletionBusy]=useState(false);
  if(!enabled)return null;
  const updateDeletion=async(event:FormEvent<HTMLFormElement>,cancel=false)=>{
    event.preventDefault();setDeletionFeedback(null);setDeletionBusy(true);
    const form=new FormData(event.currentTarget);
    try{
      const result=await submit('/api/account/deletion',cancel?'DELETE':'POST',{password:String(form.get('password')||'')});
      setDeletion(result.deletion||null);
      setDeletionFeedback({message:cancel?'Account deletion was cancelled.':'Account deletion is scheduled. You can cancel it before the scheduled date.'});
      event.currentTarget.reset();
      setDeletionOpen(false);
    }catch(error){setDeletionFeedback({message:error instanceof Error?error.message:'Could not update the deletion request.',error:true});}
    finally{setDeletionBusy(false);}
  };
  return <section className="account-security-settings settings-danger" aria-label="Delete account">
      <div className="preference-row">
        <span><strong>Delete account</strong><small>{deletion?.scheduledFor?`Scheduled for ${new Date(deletion.scheduledFor).toISOString().slice(0,16).replace('T',' ')} UTC. Sign in to cancel before then.`:'Permanently remove your account after a 30-day grace period.'}</small></span>
        <button type="button" className="button secondary small-button" aria-expanded={deletionOpen} onClick={()=>{setDeletionOpen(value=>!value);setDeletionFeedback(null);}}>{deletionOpen?'Close':deletion?'Cancel deletion':'Delete account'}</button>
      </div>
      {deletionOpen&&<form className="account-security-form" onSubmit={event=>void updateDeletion(event,!!deletion)}>
        {!deletion&&<label className="account-deletion-confirm"><input type="checkbox" name="confirm" required/><span>I understand my profile, posts, and uploaded media will be removed after 30 days.</span></label>}
        <label><span>Current password</span><input type="password" name="password" required maxLength={128} autoComplete="current-password"/></label>
        <button className="button secondary small-button" disabled={deletionBusy}>{deletionBusy?'Saving…':deletion?'Cancel scheduled deletion':'Schedule deletion'}</button>
        {deletionFeedback&&<p className={deletionFeedback.error?'settings-note account-security-error':'settings-note'} role={deletionFeedback.error?'alert':'status'}>{deletionFeedback.message}</p>}
      </form>}
  </section>;
}
