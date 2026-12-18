import { WaitlistStatus } from '../beta/BetaNotice';
import { getTurnstileToken } from '../../shared/security/turnstile';
import { LocalAccountForm, LOCAL_TEST_PASSCODE } from '../local-testing/LocalGate';
import { appFetch as fetch, isLocalMode } from '../../shared/runtime/app-mode';
import { type PostAudience } from '../../domain/settings';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Mail } from 'lucide-react';
import { type Data, type Person } from '../../domain/model';
import legalVersion from '../legal/legal-version.json';

export function DisableTwoStepForm({local,onCancel,onConfirm}:{local:boolean;onCancel:()=>void;onConfirm:(password:string)=>Promise<void>}){
  const [password,setPassword]=useState('');
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const inputRef=useRef<HTMLInputElement>(null);
  const submit=async(event:FormEvent)=>{
    event.preventDefault();
    if(pending||!password)return;
    setPending(true);
    setError('');
    try{await onConfirm(password);}
    catch(error){
      setPassword('');
      setError(error instanceof Error?error.message:'Could not turn off two-step verification.');
      inputRef.current?.focus();
    }finally{setPending(false);}
  };
  return <>
    <p className="dialog-description">{local?'Enter the local test passcode to try turning off two-step verification.':'Confirm your current password to turn off two-step verification.'}</p>
    <form className="stack-form" onSubmit={submit}>
      <label>{local?'Local test passcode':'Current password'}
        <input ref={inputRef} autoFocus type="password" autoComplete={local?'off':'current-password'} inputMode={local?'numeric':undefined} maxLength={local?LOCAL_TEST_PASSCODE.length:128} value={password} readOnly={pending} onChange={event=>setPassword(event.target.value)} required/>
      </label>
      {error&&<p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={onCancel} disabled={pending}>Cancel</button>
        <button type="submit" className="button primary" disabled={!password||pending}>{pending?'Turning off…':'Turn off two-step verification'}</button>
      </div>
    </form>
  </>;
}

export type AccountFormProps={data:Data;referral:string;onCreate:(p:Person,twoStepEnabled?:boolean,postAudience?:PostAudience)=>void|Promise<void>;onSelect:(id:string)=>void;initialMode?:'signup'|'login'|'waitlist';onWaitlisted:()=>void;onWaitlistSessionChange:(active:boolean)=>void;onWaitlistSignOut:()=>Promise<void>;onGuest:()=>void};
export function AccountForm(props:AccountFormProps) {
  return isLocalMode()?<LocalAccountForm data={props.data} onCreate={props.onCreate} onSelect={props.onSelect}/>:<ServerAccountForm {...props}/>;
}
export function ServerAccountForm({data,referral,onCreate,initialMode='login',onGuest,onWaitlisted,onWaitlistSessionChange,onWaitlistSignOut}:AccountFormProps) {
  const [mode,setMode]=useState<'signup'|'login'>(initialMode==='signup'?'signup':'login');
  const [waitlist,setWaitlist]=useState<{verified:boolean;username?:string}|null>(initialMode==='waitlist'?{verified:true}:null);
  const [displayName,setDisplayName]=useState('');
  const [birthday,setBirthday]=useState('');
  const [signupStep,setSignupStep]=useState<0|1|2>(0);
  const [ageIneligible,setAgeIneligible]=useState(false);
  const [username,setUsername]=useState('');const [email,setEmail]=useState('');const [password,setPassword]=useState('');
  const [acceptTerms,setAcceptTerms]=useState(false);
  const [challenge,setChallenge]=useState<{id:string;resendAt:number;emailHint?:string}|null>(null);const [code,setCode]=useState('');const [seconds,setSeconds]=useState(0);
  const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);const [forgotBusy,setForgotBusy]=useState(false);const [showPassword,setShowPassword]=useState(false);const [unverified,setUnverified]=useState(false);
  const turnstileMountRef=useRef<HTMLDivElement>(null);
  const authRequest=async(path:string,data:Record<string,unknown>,action:string)=>{
    const turnstileToken=await getTurnstileToken(action,undefined,turnstileMountRef.current);
    return fetch(path,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({...data,turnstileToken})});
  };
  useEffect(()=>{if(!challenge)return;const tick=()=>setSeconds(Math.max(0,Math.ceil((challenge.resendAt-Date.now())/1000)));tick();const timer=window.setInterval(tick,1000);return()=>window.clearInterval(timer);},[challenge]);
  const resend=async()=>{
    if(busy||forgotBusy)return;
    setBusy(true);setError('');setMessage('');
    try{
      const response=await authRequest('/api/auth/verification/resend',{email},'verification_resend');
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.error||'Could not resend the verification email.');
      setMessage(result.message||'Check your email.');
    }catch(error){setError(error instanceof Error?error.message:'Could not resend the verification email.');}
    finally{setBusy(false);}
  };
  const resendCode=async()=>{
    if(!challenge||busy||seconds>0)return;
    setBusy(true);setError('');setMessage('');
    try{
      const response=await authRequest('/api/auth/login/resend',{challengeId:challenge.id},'login_resend');
      const result=await response.json().catch(()=>({}));
      if(typeof result.resendAt==='number')setChallenge({...challenge,resendAt:result.resendAt});
      if(!response.ok)throw new Error(result.error||'Could not resend the sign-in code.');
      setCode('');setMessage('A new sign-in code has been sent.');
    }catch(error){setError(error instanceof Error?error.message:'Could not resend the sign-in code.');}
    finally{setBusy(false);}
  };
  const submit=async(event:FormEvent)=>{event.preventDefault();if(busy||forgotBusy)return;const normalizedEmail=email.trim().toLowerCase();if(email!==normalizedEmail)setEmail(normalizedEmail);setBusy(true);setError('');setMessage('');setUnverified(false);try{
    if(challenge){const response=await authRequest('/api/auth/login/verify-code',{challengeId:challenge.id,code},'login_verify');const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not verify the sign-in code.');const user=result.user;await onCreate({id:user.id,name:user.name,firstName:user.firstName,lastName:user.lastName,username:user.username,bio:'',color:'sage',verified:user.verified===true},user.twoStepEnabled===true,user.postAudience);return;}
    if(mode==='signup'&&signupStep===0){
      if(ageIneligible)return;
      const response=await authRequest('/api/auth/signup/eligibility',{birthday},'signup_eligibility');
      const result=await response.json().catch(()=>({}));
      if(result.code==='signup_age_ineligible'){setAgeIneligible(true);setBirthday('');}
      if(!response.ok)throw new Error(result.error||'Could not check your birthday. Try again.');
      setSignupStep(1);return;
    }
    if(mode==='signup'&&signupStep===1){setShowPassword(false);setSignupStep(2);return;}
    const name=displayName.trim();
    if(mode==='signup'&&!name)throw new Error('Enter a display name.');
    if(mode==='signup'&&name.length>50)throw new Error('Your display name can be up to 50 characters.');
    const response=await authRequest(mode==='signup'?'/api/auth/signup':'/api/auth/login',mode==='signup'?{name,username,email:normalizedEmail,password,birthday,acceptTerms,termsVersion:legalVersion.version,referral}:{identifier:normalizedEmail,password},mode==='signup'?'signup':'login');const result=await response.json().catch(()=>({}));if(!response.ok){const deliveryFailed=result.code==='verification_delivery_failed';setUnverified(result.code==='email_not_verified'||deliveryFailed);if(deliveryFailed){setMode('login');setPassword('');setBirthday('');}if(result.code==='signup_age_ineligible'||result.code==='invalid_birthday'){setSignupStep(0);setAgeIneligible(result.code==='signup_age_ineligible');setBirthday('');setPassword('');}throw new Error(result.error||'Account request failed.');}
    if(mode==='signup'){setPassword('');setBirthday('');setWaitlist({verified:false});setMessage('');return;}
    if(result.waitlisted){onWaitlisted();setPassword('');setWaitlist({verified:true,username:result.username});return;}
    if(result.twoStepRequired){setChallenge({id:result.challengeId,resendAt:result.resendAt,emailHint:result.emailHint});setPassword('');setCode('');return;}
    const user=result.user;await onCreate({id:user.id,name:user.name,firstName:user.firstName,lastName:user.lastName,username:user.username,bio:'',color:'sage',verified:user.verified===true},user.twoStepEnabled===true,user.postAudience);
  }catch(e){setError(e instanceof Error?e.message:'Account request failed.');}finally{setBusy(false);}};
  const forgot=async()=>{const normalizedEmail=email.trim().toLowerCase();if(!normalizedEmail){setError('Enter your email first.');return;}setForgotBusy(true);setError('');setMessage('');try{const response=await authRequest('/api/auth/password/forgot',{email:normalizedEmail},'password_forgot');const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not request a password reset.');setMessage(result.message||'If an account exists, a reset link is on its way.');}catch(error){setError(error instanceof Error?error.message:'Could not request a password reset.');}finally{setForgotBusy(false);}};
  const switchMode=()=>{
    setMode(mode==='signup'?'login':'signup');
    setSignupStep(0);
    setPassword('');
    setAcceptTerms(false);
    setShowPassword(false);
    setUnverified(false);
    setError('');
    setMessage('');
  };
  if(waitlist)return <WaitlistStatus
    signedIn={!!data.current} verified={waitlist.verified} username={waitlist.username} email={email}
    onGuest={onGuest} onWaitlistSessionChange={onWaitlistSessionChange} onSignOut={()=>void onWaitlistSignOut()} onResend={()=>void resend()} busy={busy} error={error} message={message}
    onSignIn={()=>{setWaitlist(null);setMode('login');setPassword('');setMessage('');setError('');}} turnstileMountRef={turnstileMountRef}
  />;

  if(challenge)return <section>
    <header className="account-intro">
      <span className="account-status-icon" aria-hidden="true"><Mail size={23}/></span>
      <h2 id="account-dialog-title">Check your email</h2>
      <p>Enter the sign-in code sent to <strong>{challenge.emailHint||'your verified email'}</strong>.</p>
    </header>
    <form className="account-fields" onSubmit={submit}>
      <div className="account-field">
        <div className="account-field-heading"><label htmlFor="login-verification-code">Six-digit code</label><small>Expires in 10 minutes</small></div>
        <input id="login-verification-code" className="account-verification-code" autoFocus autoComplete="one-time-code"
          inputMode="numeric" pattern="[0-9]{6}" value={code} onChange={event=>setCode(event.target.value.replace(/\D/g,'').slice(0,6))}
          placeholder="000000" maxLength={6} required/>
      </div>
      {error&&<p role="alert" className="account-feedback error">{error}</p>}
      {message&&<p role="status" className="account-feedback">{message}</p>}
      <button className="account-primary" disabled={busy||code.length!==6}>
        {busy?'Verifying…':'Verify and sign in'}<ArrowRight size={17} aria-hidden="true"/>
      </button>
      <button type="button" className="link account-resend" disabled={busy||seconds>0} onClick={()=>void resendCode()}>
        {seconds>0?'Resend in '+seconds+'s':'Resend code'}
      </button>
      <div ref={turnstileMountRef} className="turnstile-mount"/>
    </form>
    <div className="account-footer">
      <button type="button" className="link" disabled={busy} onClick={()=>{setChallenge(null);setCode('');setError('');setMessage('');}}>Back to sign in</button>
    </div>
  </section>;

  const signingUp=mode==='signup';
  return <section>
    <header className="account-intro">
      <h2 id="account-dialog-title">{signingUp?'Join the waitlist':'Welcome back'}</h2>
      <p>{signingUp?ageIneligible?'You aren’t eligible to create a Rebur account.':['Let’s start with your birthday. It stays private.','Use your email and create a password.','Choose a display name and reserve your username.'][signupStep]:'Sign in to your Rebur account.'}</p>
    </header>
    {signingUp&&!ageIneligible&&<div className="account-progress" aria-live="polite" aria-atomic="true">
      <div className="account-progress-label"><span>Step {signupStep+1} of 3</span><span>{['Birthday','Email and password','Display name and username'][signupStep]}</span></div>
      <div className="account-progress-track" aria-hidden="true">{[0,1,2].map(step=><span key={step} className={step<=signupStep?'complete':undefined}/>)}</div>
    </div>}
    {signingUp&&ageIneligible?<div className="account-fields"><button type="button" className="account-primary" onClick={onGuest}>Continue browsing<ArrowRight size={17} aria-hidden="true"/></button></div>:<form key={`${mode}-${signupStep}`} className="account-fields" autoComplete="on" onSubmit={submit}>
      <fieldset className="account-step-fields" disabled={busy||forgotBusy}>
      {signingUp&&signupStep===0&&<div className="account-field">
        <label htmlFor="signup-birthday">Birthday</label>
        <input id="signup-birthday" type="date" autoComplete="bday" aria-describedby="signup-birthday-hint"
          value={birthday} onChange={event=>setBirthday(event.target.value)} required/>
        <small id="signup-birthday-hint">We use your birthday to check eligibility.</small>
      </div>}
      {signingUp&&signupStep===2&&<>
        <div className="account-field">
          <label htmlFor="account-display-name">Display Name</label>
          <input id="account-display-name" autoComplete="name" autoFocus value={displayName} onChange={event=>setDisplayName(event.target.value)} maxLength={50} required/>
        </div>
        <div className="account-field">
          <label htmlFor="account-username">Username</label>
          <div className="account-input-addon">
            <span aria-hidden="true">@</span>
            <input id="account-username" autoComplete="username" autoCapitalize="none" spellCheck={false}
              value={username} onChange={event=>setUsername(event.target.value.toLowerCase())}
              minLength={3} maxLength={20} pattern="[a-z0-9_]{3,20}" title="3–20 letters, numbers, or underscores" required/>
          </div>
        </div>
      </>}
      {(!signingUp||signupStep===1)&&<><div className="account-field">
        <label htmlFor="account-identifier">{signingUp?'Email':'Email or username'}</label>
        <input id="account-identifier" type={signingUp?'email':'text'} autoComplete={signingUp?'email':'username'}
          autoFocus autoCapitalize="none" spellCheck={false} value={email} onChange={event=>setEmail(event.target.value)} maxLength={254} required/>
      </div>
      <div className="account-field">
        <div className="account-field-heading">
          <label htmlFor="account-password">Password</label>
          {signingUp?<small id="account-password-hint">12+ characters</small>:<button type="button" className="link" disabled={forgotBusy||busy} onClick={()=>void forgot()}>
            {forgotBusy?'Sending…':'Forgot password?'}
          </button>}
        </div>
        <div className="account-input-addon">
          <input id="account-password" type={showPassword?'text':'password'} autoComplete={signingUp?'new-password':'current-password'}
            aria-describedby={signingUp?'account-password-hint':undefined} value={password} onChange={event=>setPassword(event.target.value)}
            minLength={signingUp?12:undefined} maxLength={128} required/>
          <button type="button" className="account-password-toggle" aria-label={showPassword?'Hide password':'Show password'} onClick={()=>setShowPassword(value=>!value)}>
            {showPassword?<EyeOff size={18}/>:<Eye size={18}/>}
          </button>
        </div>
      </div></>}
      {signingUp&&signupStep===2&&<div className="account-consent">
        <input id="account-consent" type="checkbox" aria-labelledby="account-consent-copy" checked={acceptTerms} onChange={event=>setAcceptTerms(event.target.checked)} required/>
        <span id="account-consent-copy">
          <label htmlFor="account-consent">I agree to the </label>
          <a className="link" href="/terms" target="_blank" rel="noreferrer">Terms</a> and{' '}
          <a className="link" href="/guidelines" target="_blank" rel="noreferrer">Community Guidelines</a>. I’ve read the{' '}
          <a className="link" href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
        </span>
      </div>}
      </fieldset>
      {error&&<p role="alert" className="account-feedback error">{error}</p>}
      {message&&<p role="status" className="account-feedback">{message}</p>}
      {unverified&&<button type="button" className="link account-resend" disabled={busy||forgotBusy} onClick={()=>void resend()}>Resend verification email</button>}
      <div className="account-step-actions">
        {signingUp&&signupStep>0&&<button type="button" className="account-secondary" disabled={busy} onClick={()=>{setSignupStep(signupStep===2?1:0);setShowPassword(false);setError('');setMessage('');}}><ArrowLeft size={16} aria-hidden="true"/>Back</button>}
        <button className="account-primary" disabled={busy||forgotBusy}>
          {busy?(signingUp?signupStep===0?'Checking…':'Joining…':'Signing in…'):signingUp?signupStep===2?'Join waitlist':'Continue':'Sign in'}<ArrowRight size={17} aria-hidden="true"/>
        </button>
      </div>
      <div ref={turnstileMountRef} className="turnstile-mount"/>
    </form>}
    <div className="account-footer">
      <span>{signingUp?'Already have an account?':'New to Rebur?'}</span>
      <button type="button" className="link" disabled={busy||forgotBusy} onClick={switchMode}>{signingUp?'Sign in':'Sign up'}</button>
    </div>
  </section>;
}
