import {useEffect,useState, type ReactNode} from 'react';
import {LockKeyhole} from 'lucide-react';
import type {Data, Person} from '../../domain/model';
import {uid} from '../../domain/model';
import './local.css';

export const LOCAL_TEST_PASSCODE='0626';

export function LocalGate({children}:{children:ReactNode}) {
  const [unlocked,setUnlocked]=useState(false);
  const [passcode,setPasscode]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{if(!unlocked)document.title='Local testing — Rebur';},[unlocked]);
  if(unlocked)return <><div className="local-banner"><span><strong>Local testing</strong><small>Saved on this browser · No live account or database connection</small></span><button className="button secondary small-button" onClick={()=>{setPasscode('');setUnlocked(false);}}>Lock</button></div>{children}</>;
  return <main className="local-gate"><meta name="robots" content="noindex, nofollow"/><form className="stack-form local-gate-card" onSubmit={event=>{event.preventDefault();if(passcode===LOCAL_TEST_PASSCODE){setPasscode('');setError('');setUnlocked(true);}else{setError('Incorrect passcode. Try again.');setPasscode('');}}}><LockKeyhole size={28}/><h1>Local testing</h1><p>Try Rebur with sample profiles, posts, and media. Your test activity stays in this browser.</p><label>Passcode<input autoFocus type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4}" maxLength={4} value={passcode} onChange={event=>setPasscode(event.target.value.replace(/\D/g,''))} required/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={passcode.length!==4}>Unlock local app</button><small>Testing access only. Use sample information here.</small></form></main>;
}

export function LocalAccountForm({data,onCreate,onSelect}:{data:Data;onCreate:(person:Person)=>void;onSelect:(id:string)=>void}) {
  const [name,setName]=useState('');
  const [username,setUsername]=useState('');
  const [error,setError]=useState('');
  return <><p className="dialog-description">Choose a test profile or create one on this device. No email or password needed.</p><div className="local-profiles">{data.people.map(person=><button className="button secondary" key={person.id} onClick={()=>onSelect(person.id)}>{person.name} <small>@{person.username}</small></button>)}</div><form className="stack-form" onSubmit={event=>{event.preventDefault();if(data.people.some(person=>person.username.toLowerCase()===username)){setError('That test username is already in use.');return;}onCreate({id:uid(),name:name.trim(),username,bio:'',color:'sage'});}}><label>Display Name<input value={name} onChange={event=>setName(event.target.value)} maxLength={50} required/></label><label>Username<input value={username} onChange={event=>setUsername(event.target.value.toLowerCase())} pattern="[a-z0-9_]{3,20}" minLength={3} maxLength={20} required/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={!name.trim()}>Create test profile</button></form></>;
}
