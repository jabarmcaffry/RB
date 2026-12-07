import {PrivacyChoices} from './PrivacyChoices';
import type {PrivacyState} from './privacy';
import {homepagePreference} from './navigation';
import type {AppActionStore} from './support-actions';
import {appFetch as fetch, isLocalMode, isPublicServer} from './app-mode';
import {useEffect,useState,type ReactNode} from 'react';
import {useLocation} from 'react-router';
import {
  Bell,ChevronRight,Database,Info,LockKeyhole,Palette,
  Shield,SlidersHorizontal,Trash2,UserRound,Users,Download,LogOut
} from 'lucide-react';
import type {Data,Person} from './model';
import {Avatar} from './Avatar';
import {ContactSupport} from './Support';
import {BirthdaySettings} from './BirthdaySettings';
import {AccountDeletionSettings,AccountSecuritySettings} from './AccountSecuritySettings';
import type {SupportTicket} from './support-model';
import {getSettings,type UserSettings} from './settings';
import './settings.css';

const sections=[
  ['account','Account',UserRound,'Profile, account access, and your starting page.'],
  ['verification','Two-step verification',LockKeyhole,'Protect sign-ins with a code sent to your email.'],
  ['security','Sessions & alerts',Shield,'Review signed-in devices and sign-in notices.'],
  ['privacy','Privacy & safety',Shield,'Discoverability and blocked accounts.'],
  ['audience','Audience & interactions',Users,'Controls for posts and conversations.'],
  ['notifications','Notifications',Bell,'Updates from Rebur.'],
  ['content','Content preferences',SlidersHorizontal,'Recommendations and media.'],
  ['display','Accessibility & display',Palette,'Appearance and accessibility.'],
  ['data','Your data',Database,'Review, export, and manage your information.'],
  ['about','Help & about',Info,'Get help and learn about Rebur.'],
  ['support','Contact support',Info,'Send a request and read replies in the app.'],
] as const;
export const settingsPageTitle=(section:string)=>sections.find(([id])=>id===section)?.[1]||'Settings';

type SectionId=typeof sections[number][0];
type BooleanSetting={ [K in keyof UserSettings]:UserSettings[K] extends boolean?K:never }[keyof UserSettings];

function Row({title,description,children}:{title:string;description:string;children?:ReactNode}){
  return <div className="preference-row"><span><strong>{title}</strong><small>{description}</small></span>{children}</div>;
}
function Switch({label,checked,onChange}:{label:string;checked:boolean;onChange:(value:boolean)=>void}){
  return <label className="preference-switch"><input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={event=>onChange(event.target.checked)}/><span aria-hidden="true"/></label>;
}
export function SettingsPage({data,section,storageError,onSection,onUpdate,onHomepage,onEdit,onJoin,onSignOut,onUnblock,onResolveFollow,onExport,onMarkRead,onResetFeedActivity,onAgeRestrictionsChange,onPrivacyChange,onInfo,onSupportTicket,twoStepEnabled,onSetTwoStep,onSetPush,actionStore,onActionError,accountEmail,accountDeletion,accountAccessEnabled}:{data:Data;section:string;storageError:string;onSection:(section:string)=>void;onUpdate:(patch:Partial<UserSettings>)=>void;onHomepage:(value:string)=>void;onEdit:()=>void;onJoin:()=>void;onSignOut:()=>void;onUnblock:(id:string)=>void;onResolveFollow:(requester:string,approve:boolean)=>void;onExport:()=>void;onMarkRead:()=>void;onResetFeedActivity:()=>void;onAgeRestrictionsChange:(activityRestricted:boolean,autoplayRestricted:boolean,privacy?:PrivacyState)=>void;onPrivacyChange:(privacy:PrivacyState,purpose:'personalization'|'analytics',enabled:boolean)=>void;onInfo:(kind:'about'|'privacy'|'guidelines')=>void;onSupportTicket:(ticket:SupportTicket)=>void;twoStepEnabled:boolean;onSetTwoStep:(enabled:boolean)=>void;onSetPush:(enabled:boolean,save:(signal:AbortSignal)=>Promise<void>)=>void;actionStore:AppActionStore;onActionError:(error:Error,retry?:()=>void)=>void;accountEmail?:string;accountDeletion?:{requestedAt:string;scheduledFor:string}|null;accountAccessEnabled:boolean}){
  const location=useLocation();
  const me=data.people.find(person=>person.id===data.current);
  const preferences=getSettings(data);
  const blocked=(me?data.blocks[me.id]||[]:[]).map(id=>data.people.find(person=>person.id===id)).filter((person):person is Person=>!!person);
  const followRequests=(data.followRequests||[]).filter(request=>request.recipient===me?.id);
  const selected=sections.find(([id])=>id===section);
  const signInPrompt=(icon:ReactNode,title:string,description:string)=><div className="settings-empty">{icon}<h3>{title}</h3><p>{description}</p><button className="button primary small-button" onClick={onJoin}>Sign in</button></div>;
  const [sessions,setSessions]=useState<{id:string;userAgent:string;lastSeenAt:string|null;current:boolean}[]>([]);
  const [sessionsError,setSessionsError]=useState('');
  const [pushError,setPushError]=useState('');
  const [birthdayEditorFor,setBirthdayEditorFor]=useState<string|null>(null);

  useEffect(()=>{if(section!=='security'||!me||!isPublicServer())return;let cancelled=false;fetch('/api/account/sessions',{credentials:'same-origin'}).then(async response=>{const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not load sessions.');if(!cancelled)setSessions(result.sessions||[]);}).catch(error=>{if(!cancelled)setSessionsError(error.message||'Could not load sessions.');});return()=>{cancelled=true;};},[section,me?.id]);
  const setPush=(enabled:boolean)=>{
    setPushError('');if(isLocalMode()){onUpdate({notifyPush:enabled});return;}
    onSetPush(enabled,async signal=>{
      const pushFetch:typeof fetch=(path,init)=>fetch(path,{...init,signal});
      if(!('serviceWorker'in navigator)||!('PushManager'in window))throw new Error('Push notifications are not supported by this browser.');
      const registration=await navigator.serviceWorker.register('/sw.js');signal.throwIfAborted();
      if(!enabled){
        const subscription=await registration.pushManager.getSubscription();signal.throwIfAborted();
        if(subscription){const response=await pushFetch('/api/account/push-subscriptions',{method:'DELETE',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({endpoint:subscription.endpoint})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not turn off push notifications.');await subscription.unsubscribe();}
        return;
      }
      const keyResponse=await pushFetch('/api/account/push-key',{credentials:'same-origin'});const {publicKey}=await keyResponse.json();
      if(!keyResponse.ok||!publicKey)throw new Error('Push delivery is not configured on Rebur yet.');
      const permission=await Notification.requestPermission();signal.throwIfAborted();if(permission!=='granted')throw new Error('Allow notifications in your browser to enable push.');
      const encodedKey=publicKey.replace(/-/g,'+').replace(/_/g,'/'),applicationServerKey=Uint8Array.from(atob(encodedKey+'='.repeat((4-encodedKey.length%4)%4)),character=>character.charCodeAt(0));
      const subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});signal.throwIfAborted();
      const saved=await pushFetch('/api/account/push-subscriptions',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(subscription)});const result=await saved.json().catch(()=>({}));
      if(!saved.ok)throw new Error(result.error||'Could not save push subscription.');
    });
  };  const toggle=(key:BooleanSetting,title:string,description:string)=><Row title={title} description={description}><Switch label={title} checked={preferences[key]} onChange={value=>onUpdate({[key]:value})}/></Row>;
  const birthdayOpen=birthdayEditorFor===me?.id;
  const birthdayRow=me&&accountAccessEnabled&&<>
    <Row title="Birthday" description="Manage the private birthday on your account.">
      <button type="button" className="button secondary small-button" aria-expanded={birthdayOpen} onClick={()=>setBirthdayEditorFor(birthdayOpen?null:me.id)}>{birthdayOpen?'Close':'Manage'}</button>
    </Row>
    {birthdayOpen&&<BirthdaySettings key={me.id} onAgeRestrictionsChange={onAgeRestrictionsChange}/>}
  </>;
  const contents:Record<SectionId,ReactNode>={
    support:<>{!me&&new URLSearchParams(location.search).get('account')==='age-restricted'&&<p className="account-feedback error" role="alert">Your account is restricted because it does not meet Rebur’s minimum age. Contact support here if this was a mistake.</p>}<ContactSupport key={data.current||'guest'} accountId={data.current} localTickets={data.supportTickets||[]} onLocalTicket={onSupportTicket} actionStore={actionStore} onActionError={onActionError}/></>,
    account:me?<><div className="settings-profile"><Avatar person={me} size="medium"/><span><strong>{me.name}</strong><small>@{me.username}</small></span><button className="button secondary small-button" onClick={onEdit}>Edit profile</button></div><Row title="Default page" description="Choose the first page you see when you open Rebur."><select aria-label="Default homepage tab" value={homepagePreference(data,me.id)} onChange={event=>onHomepage(event.target.value)}><option value="home">Search</option><option value="for-you">For You</option></select></Row>{birthdayRow}<AccountSecuritySettings key={me.id} enabled={accountAccessEnabled} email={accountEmail}/><Row title="Log out" description="Log out of this Rebur account."><button className="button secondary small-button" onClick={onSignOut}><LogOut size={15}/>Log out</button></Row><AccountDeletionSettings enabled={accountAccessEnabled} deletion={accountDeletion}/></>:<div className="settings-empty"><UserRound size={24}/><h3>Create an account</h3><p>Choose a profile to save your preferences.</p><button className="button primary small-button" onClick={onJoin}>Create account</button></div>,
    verification:me?<><p className="settings-section-intro">Add a second step to sign-in. Rebur will email you a one-time code after your password is accepted.</p><Row title="Require a sign-in code" description="A six-digit code is sent to your verified email whenever you sign in."><Switch label="Require a sign-in code" checked={twoStepEnabled} onChange={onSetTwoStep}/></Row><p className="settings-note">Keep access to your verified email to avoid being locked out.</p></>:<div className="settings-empty"><LockKeyhole size={24}/><h3>Sign in protection</h3><p>Sign in to manage two-step verification.</p><button className="button primary small-button" onClick={onJoin}>Sign in</button></div>,
    security:me?<>{toggle('loginAlerts','New device alerts','Get an email when a new browser signs in to this account.')}{sessionsError&&<p className="settings-note" role="alert">{sessionsError}</p>}{sessions.length>0&&<><h3>Active sessions</h3><p className="settings-note">Browsers currently signed in to this account. This device cannot be ended here.</p><div className="settings-blocked">{sessions.map(session=><div key={session.id}><span><strong>{session.current?'This device':session.userAgent.slice(0,96)||'Browser session'}</strong><small>{session.lastSeenAt?`Last active ${new Date(session.lastSeenAt).toLocaleString()}`:'Active session'}{session.current?' Â· Current session':''}</small></span>{!session.current&&<button className="button secondary small-button" onClick={()=>{fetch(`/api/account/sessions/${session.id}`,{method:'DELETE',credentials:'same-origin'}).then(async response=>{const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not end session.');setSessions(items=>items.filter(item=>item.id!==session.id));}).catch(error=>setSessionsError(error.message||'Could not end session.'));}}>Sign out</button>}</div>)}</div>{sessions.some(session=>!session.current)&&<Row title="Sign out other sessions" description="End every other signed-in browser for this account."><button className="button secondary small-button" onClick={()=>{fetch('/api/account/sessions',{method:'DELETE',credentials:'same-origin'}).then(async response=>{const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not end sessions.');setSessions(items=>items.filter(item=>item.current));}).catch(error=>setSessionsError(error.message||'Could not end sessions.'));}}>Sign out all</button></Row>}</>}</>:signInPrompt(<Shield size={24}/>,'Sign-in activity','Sign in to manage new-device alerts and active sessions.'),
    privacy:(
      <>
        {me&&<>
          {toggle('allowCrawling','Allow search engines to show public posts','On by default. Turn this off to ask search engines not to index your public profile and eligible public posts.')}
          {toggle('privateAccount','Private account','Private profiles show posts only to approved followers. New follow requests appear below for approval.')}
          <h3>Follow requests</h3>
          {followRequests.length?<div className="settings-blocked">{followRequests.map(request=>{const person=data.people.find(candidate=>candidate.id===request.requester);if(!person)return null;return <div key={`${request.requester}:${request.created}`}><span><strong>{person.name}</strong><small>@{person.username} · {new Date(request.created).toLocaleDateString()}</small></span><span className="settings-request-actions"><button className="button primary small-button" onClick={()=>onResolveFollow(request.requester,true)}>Approve</button><button className="button secondary small-button" onClick={()=>onResolveFollow(request.requester,false)}>Decline</button></span></div>;})}</div>:<p className="settings-note">No pending follow requests.</p>}
        </>}
        {blocked.length?(
          <>
            <h3>Blocked accounts</h3>
            <div className="settings-blocked">
              {blocked.map(person=>(
                <div key={person.id}>
                  <span><strong>{person.name}</strong><small>@{person.username}</small></span>
                  <button className="button secondary small-button" aria-label={`Unblock ${person.name}`} onClick={()=>onUnblock(person.id)}>Unblock</button>
                </div>
              ))}
            </div>
          </>
        ):me&&<Row title="Blocked accounts" description="People you block cannot interact with your account."><span className="settings-value">No blocked accounts</span></Row>}
        <Row title="Privacy information" description="Review how your information is handled."><button className="button secondary small-button" onClick={()=>onInfo('privacy')}>Privacy</button></Row>
      </>
    ),
    audience:me?<><Row title="Default post audience" description="Choose who can see your new posts by default."><select className="post-audience-select" aria-label="Default post audience" value={preferences.postAudience} onChange={event=>onUpdate({postAudience:event.target.value as UserSettings['postAudience']})}><option value="everyone">Everyone</option><option value="followers">Friends</option><option value="private">Private · Only me</option></select></Row><Row title="Who can reply" description="Choose who can reply to your posts. This applies to existing and new posts."><select aria-label="Who can reply" value={preferences.allowReplies} onChange={event=>onUpdate({allowReplies:event.target.value as UserSettings['allowReplies']})}><option value="everyone">Everyone</option><option value="following">People you follow</option><option value="mentioned">People you mention</option></select></Row><Row title="Who can mention you" description="Control who can include your @username in posts and replies."><select aria-label="Who can mention you" value={preferences.allowMentions} onChange={event=>onUpdate({allowMentions:event.target.value as UserSettings['allowMentions']})}><option value="everyone">Everyone</option><option value="following">People you follow</option><option value="none">No one</option></select></Row></>:signInPrompt(<Users size={24}/>,'Audience controls','Sign in to choose who can see and interact with your posts.'),
    notifications:me?<>{toggle('notifyReplies','Replies','Get notified when someone replies to your posts or replies.')}{toggle('notifyFollowedPosts','Posts from accounts you follow','Get updates when accounts you follow publish.')}{toggle('notifyLikes','Likes','Get notified when someone likes your post.')}{toggle('notifyMentions','Mentions','Get notified when someone mentions you.')}{toggle('notifyReposts','Reposts','Get notified when someone reposts your post.')}{toggle('notifyFollows','New followers','Get notified when someone follows you.')}{toggle('notifyEmail','Email notifications','Send account activity updates to your verified email.') }<Row title="Browser push" description="Show Rebur alerts on this browser for new account activity."><Switch label="Browser push notifications" checked={preferences.notifyPush} onChange={value=>void setPush(value)}/></Row>{pushError&&<p className="settings-note" role="alert">{pushError}</p>}<Row title="Mark notifications as read" description="Clear the unread indicator for this account."><button className="button secondary small-button" onClick={onMarkRead}>Mark all as read</button></Row></>:signInPrompt(<Bell size={24}/>,'Notification settings','Sign in to manage your notifications.'),
    content:<>{me&&<>{accountAccessEnabled?<PrivacyChoices privacy={data.privacy} personalized={preferences.personalizeInterests} onPersonalize={value=>onUpdate({personalizeInterests:value})} onChange={onPrivacyChange}/>:toggle('personalizeInterests','Personalized For You feed','Use your in-app activity to rank posts in the For You feed.')}{preferences.personalizeInterests&&<Row title="Reset recommendations" description="Clear activity used to personalize your feed without deleting posts or interactions."><button className="button secondary small-button" onClick={onResetFeedActivity}><Trash2 size={15}/>Reset</button></Row>}</>}{data.autoplayRestricted?<Row title="Video playback" description="Videos play when you press play."/>:toggle('autoplayVideos','Autoplay videos','Start videos automatically as you browse. Data saver takes priority.') }{toggle('dataSaver','Data saver','Wait to load videos until you press play.')}<label className="settings-field"><span><strong>Muted words and phrases</strong><small>Hide posts and replies containing these words or phrases. Enter one per line.</small></span><textarea aria-label="Muted words and phrases" maxLength={4000} value={preferences.mutedWords} onChange={event=>onUpdate({mutedWords:event.target.value})} placeholder={'Example: spoilers\nExample phrase'} rows={4}/></label></>,
    display:<><Row title="Theme" description="Match your device or choose an appearance."><select aria-label="Theme" value={preferences.theme} onChange={event=>onUpdate({theme:event.target.value as UserSettings['theme']})}><option value="system">Use device setting</option><option value="light">Light</option><option value="dark">Dark</option></select></Row><Row title="Text size" description="Adjust post, preview, and reply text."><select aria-label="Text size" value={preferences.readingSize} onChange={event=>onUpdate({readingSize:event.target.value as UserSettings['readingSize']})}><option value="normal">Standard</option><option value="large">Larger</option></select></Row>{toggle('reducedMotion','Reduce motion','Limit animations and transitions.')}</>,
    data:<>{storageError&&<p className="settings-note" role="alert">{storageError}</p>}<Row title="Export your data" description="Download your account information and uploaded media in a ZIP archive."><button className="button secondary small-button" onClick={onExport}><Download size={15}/>Export ZIP</button></Row>{me&&<Row title="Clear recommendation activity" description="Remove activity used to personalize your feed without deleting posts or interactions."><button className="button secondary small-button" onClick={onResetFeedActivity}><Trash2 size={15}/>Clear</button></Row>}</>,
    about:<><Row title="Contact support" description="Send a request and read replies here in Rebur."><button className="button secondary small-button" onClick={()=>onSection('support')}>Contact us</button></Row><Row title="Help center" description="Find answers and guidance for using Rebur."><button className="button secondary small-button" onClick={()=>onInfo('about')}>Get help</button></Row><Row title="Community guidelines" description="Review the standards for participating on Rebur."><button className="button secondary small-button" onClick={()=>onInfo('guidelines')}>Guidelines</button></Row><Row title="Privacy information" description="Learn how information is handled by Rebur."><button className="button secondary small-button" onClick={()=>onInfo('privacy')}>Privacy</button></Row><Row title="About Rebur" description="Learn more about Rebur."><button className="button secondary small-button" onClick={()=>onInfo('about')}>About</button></Row></>
  };
  return <section className="settings-shell" aria-label="Settings">
    <h1 className="sr-only">{settingsPageTitle(section)}</h1>
    {!accountAccessEnabled&&<p className="settings-note settings-local-note">Local testing: email, push notifications, and sign-in security are previews. Nothing is sent or changed on your live account.</p>}<div className="settings-page-stack">
      {!selected&&<section className="settings-home">
        <nav className="settings-categories" aria-label="Settings categories">{sections.map(([id,label,Icon])=><button className="settings-category" key={id} onClick={()=>onSection(id)}><span className="settings-category-icon"><Icon size={18}/></span><span><strong>{label}</strong></span><ChevronRight size={17}/></button>)}</nav>
        {section!=='support'&&<p className="settings-save-note">Changes are saved automatically.</p>}
      </section>}
      {selected&&<section className="settings-detail" key={selected[0]}>
        <div className="settings-detail-content">{contents[selected[0]]}</div>
        {section!=='support'&&<p className="settings-save-note">Changes are saved automatically.</p>}
      </section>}
    </div>
  </section>;
}
