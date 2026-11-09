import {useEffect,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowRight,CalendarDays,Check,ChevronDown,Copy,KeyRound,Mail,Users} from 'lucide-react';
import {appFetch as fetch} from './app-mode';
import {BirthdaySettings} from './BirthdaySettings';

export function BetaNotice(){
  return <aside className="beta-notice" aria-label="Rebur beta">
    <span className="beta-badge">Beta</span>
    <p>Browse as a guest or join the waitlist for early access.</p>
  </aside>;
}

type Membership={username:string;approved:boolean;referralUrl:string;qualifiedReferrals:number;pendingReferrals:number};
type WaitlistProps={
  verified:boolean;
  username?:string;
  email?:string;
  signedIn:boolean;
  busy:boolean;
  error:string;
  message:string;
  onGuest:()=>void;
  onWaitlistSessionChange:(active:boolean)=>void;
  onSignOut:()=>void;
  onSignIn:()=>void;
  onResend:()=>void;
};

function formatCodeInput(value:string){
  const uppercase=value.toUpperCase();
  const code=uppercase.replace(/[\s-]/g,'');
  if(!/^[A-Z0-9]{0,6}$/.test(code))return uppercase;
  return code.length>3?code.slice(0,3)+'-'+code.slice(3):code;
}

function ReferralLink({member}:{member:Membership}){
  const [copyStatus,setCopyStatus]=useState<'idle'|'copied'|'failed'>('idle');
  const copy=async()=>{
    try{
      await navigator.clipboard.writeText(member.referralUrl);
      setCopyStatus('copied');
    }catch{
      setCopyStatus('failed');
    }
  };
  return <div className="account-referral">
    <div className="account-inline-field">
      <input aria-label="Your referral link" value={member.referralUrl} readOnly onFocus={event=>event.target.select()}/>
      <button type="button" className="account-secondary" onClick={()=>void copy()}>
        {copyStatus==='copied'?<Check size={15}/>:<Copy size={15}/>}
        {copyStatus==='copied'?'Copied':'Copy link'}
      </button>
    </div>
    <p className="account-referral-count">
      {member.qualifiedReferrals} qualified{member.pendingReferrals>0&&` · ${member.pendingReferrals} pending`}
    </p>
    {copyStatus==='copied'&&<span className="sr-only" role="status">Referral link copied.</span>}
    {copyStatus==='failed'&&<p className="account-feedback error" role="alert">Select the link to copy it manually.</p>}
  </div>;
}

export function WaitlistStatus({verified,username,email,signedIn,busy,error,message,onGuest,onWaitlistSessionChange,onSignOut,onSignIn,onResend}:WaitlistProps){
  const [member,setMember]=useState<Membership|null>(null);
  const [loading,setLoading]=useState(verified);
  const [loadError,setLoadError]=useState('');
  const [code,setCode]=useState('');
  const [redeeming,setRedeeming]=useState(false);
  const [codeError,setCodeError]=useState('');
  const [showBirthday,setShowBirthday]=useState(false);
  useEffect(()=>{
    if(!verified)return;
    const controller=new AbortController();
    setLoading(true);
    void (async()=>{
      try{
        const response=await fetch('/api/beta/status',{credentials:'same-origin',signal:controller.signal});
        const value=await response.json();
        if(controller.signal.aborted)return;
        if(!signedIn&&(response.ok||response.status===401))onWaitlistSessionChange(response.ok);
        if(!response.ok)throw Error(value.error||'Could not load your beta access.');
        setMember(value);
      }catch(error){
        if(!controller.signal.aborted)setLoadError(error instanceof Error?error.message:'Could not load your beta access.');
      }finally{
        if(!controller.signal.aborted)setLoading(false);
      }
    })();
    return()=>controller.abort();
  },[verified,signedIn,onWaitlistSessionChange]);

  const redeem=async(event:FormEvent)=>{
    event.preventDefault();
    if(!member||redeeming)return;
    setRedeeming(true);
    setCodeError('');
    try{
      const response=await fetch('/api/beta/redeem',{
        method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},
        body:JSON.stringify({code:code.replace(/[\s-]/g,'')}),
      });
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Could not use this code.');
      setMember({...member,approved:true});
      setCode('');
    }catch(error){
      setCodeError(error instanceof Error?error.message:'Could not use this code.');
    }finally{
      setRedeeming(false);
    }
  };

  const approved=member?.approved===true;
  const canSignIn=approved&&!signedIn;
  const reservedUsername=member?.username||username;
  let title='Check your inbox';
  let description:ReactNode=<>Open the verification link in {email?<strong>{email}</strong>:'your email'} to join the waitlist.</>;
  let icon:ReactNode=<Mail size={23}/>;
  if(verified){
    title='You’re on the list';
    description=<>We’ll email you when you’re in. Invite your friends to move up the list.</>;
    icon=null;
  }
  if(loading){
    title='Checking your access';
    description=null;
  }
  if(loadError){
    title='Beta access';
    description=null;
  }
  if(approved){
    title=signedIn?'Invite friends':'You’re invited';
    description=signedIn?<>Share your personal referral link.</>:<>Your beta access is ready.</>;
    if(signedIn)icon=<Users size={22}/>;
  }

  return <section className={verified&&!approved?'account-status account-waitlist':'account-status'}>
    <header className="account-intro">
      {!loading&&!loadError&&icon&&<span className="account-status-icon" aria-hidden="true">{icon}</span>}
      {verified&&!approved&&!loading&&!loadError&&reservedUsername&&<div className="account-reservation">
        <strong>@{reservedUsername}</strong><span>reserved</span>
      </div>}
      <h2 id="account-dialog-title">{title}</h2>
      {description&&<p>{description}</p>}
    </header>
    {(error||loadError)&&<p className="account-feedback error" role="alert">{error||loadError}</p>}
    {message&&<p className="account-feedback" role="status">{message}</p>}
    {approved&&signedIn&&member&&<ReferralLink member={member}/>}
    <button type="button" className="account-primary" onClick={canSignIn?onSignIn:onGuest}>
      {canSignIn?'Sign in':approved&&signedIn?'Done':'Continue browsing'}<ArrowRight size={17} aria-hidden="true"/>
    </button>
    {member&&!approved&&<div className="account-options">
      <details name="waitlist-options">
        <summary><Users size={17} aria-hidden="true"/>Invite friends<ChevronDown size={16} aria-hidden="true"/></summary>
        <div className="account-option-body"><ReferralLink member={member}/></div>
      </details>
      <details name="waitlist-options">
        <summary><KeyRound size={17} aria-hidden="true"/>Enter an access code<ChevronDown size={16} aria-hidden="true"/></summary>
        <form className="account-option-body" onSubmit={redeem}>
          <div className="account-inline-field">
            <input aria-label="Access code" value={code} onChange={event=>setCode(formatCodeInput(event.target.value))}
              placeholder="ABC-234" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={30} required disabled={redeeming}/>
            <button className="account-secondary" disabled={redeeming||!code.trim()}>{redeeming?'Checking…':'Unlock'}</button>
          </div>
          {codeError&&<p className="account-feedback error" role="alert">{codeError}</p>}
        </form>
      </details>
    </div>}
    {member&&!signedIn&&<div className="account-options">
      <details onToggle={event=>setShowBirthday(event.currentTarget.open)}>
        <summary><CalendarDays size={17} aria-hidden="true"/>Birthday<ChevronDown size={16} aria-hidden="true"/></summary>
        {showBirthday&&<div className="account-option-body"><BirthdaySettings/></div>}
      </details>
    </div>}
    {(!approved||canSignIn)&&<div className="account-footer">
      {canSignIn&&<button type="button" className="link" onClick={onGuest}>Continue browsing</button>}
      {member&&!signedIn?<button type="button" className="link" onClick={onSignOut}>Sign out</button>:<>
        {!verified&&<button type="button" className="link" disabled={busy} onClick={onResend}>{busy?'Sending…':'Resend email'}</button>}
        <button type="button" className="link" disabled={busy} onClick={onSignIn}>Back to sign in</button>
      </>}
    </div>}
  </section>;
}
