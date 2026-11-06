import {ConversationPreview,PostBylineMeta} from './ReplyPreview';
import {ConversationSheet} from './ConversationSheet';
import {conversationAncestors,conversationReplyTarget,replyFeedback,savedContributions,previousReplyView,type ReplyConversationHistory} from './conversation';
import {mergePublicContent} from './public-content';
import {useDiscovery} from './useDiscovery';
import {createStateWriter} from './state-writer';
import {LocalGate, LocalAccountForm, LOCAL_TEST_PASSCODE} from './LocalGate';
import {LOCAL_DATA_KEY, loadLocalData} from './local-data';
import {saveLocalMedia, removeLocalMedia} from './local-media';
import {appFetch as fetch, isLocalMode, isLocalPath, isPublicServer, LOCAL_PREFIX, LOCAL_TESTING_ENABLED, PUBLIC_MEDIA_UPLOADS_ENABLED, postCharacterLimit} from './app-mode';
import {AnalyticsPage,BoostForm} from './CreatorTools';
import {Avatar} from './Avatar';
import {ProfileForm} from './ProfileForm';
import {ProfileConnections,type ConnectionList} from './ProfileConnections';
import {createBoost,toggleBoost,sponsoredEntries,boostContext,type Boost} from './boosts';
import {SettingsPage,settingsPageTitle} from './SettingsPage';
import {PageBar} from './PageBar';
import {getSettings,indexingDirective,updateSettings,clearFeedActivity,filterMutedContent,canMentionUser,canReplyToPost,mentionsInText,notificationsEnabled} from './settings';
import {personalizedFeed,recordEngagement,votePost,searchContext,readingThresholdMs} from './ranking';
import {useEngagement,type EntryContext} from './useEngagement';
import {SearchPreview} from './SearchPreview';
import {PreviewText} from './PreviewText';
import {MediaSet,PostMedia,removeMedia,purgeLegacyMedia,isSupportedMediaFile} from './media';
import { useLocation, useNavigate, useNavigationType, type ClientLoaderFunctionArgs } from 'react-router';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Bell, BarChart3, TrendingUp, Bookmark, Check, ChevronDown, ChevronRight, ChevronUp, Compass, Eye, ImagePlus, Flag, Heart, ThumbsUp, ThumbsDown, Share2, LogOut, MessageCircle, MoreHorizontal, Pencil, Plus, Search, Repeat2, Settings, Shield, Shuffle, Trash2, UserRound, Users, X } from 'lucide-react';
import { attachmentsOf, blocksSummary, normalizeDraft, type DraftBlock, excerptOf, postGroups, previewGroups, PREVIEW_LINES, type PostBlock, type PostGroup,  feedEntries, directReplies, replyDescendantCount, replyThreadRoot, toggleRepost, toggleReplyRepost, emptyData, removePost, recordPostView, guestViewerId, toggle, uid, type Data, type Person, type Post, type Reply, type Notice, toggleFollow, resolveFollowRequest } from './model';

import { buildConversationIndex, searchConversations, matchingReply, chooseSurpriseCandidate, searchPreviewGroups, searchPreviewTarget, surpriseCandidates } from './search';
import {AdminDashboard} from './admin/AdminDashboard';
import {clearComposerDraft,loadComposerDraft,saveComposerDraft} from './draft-storage';
import {CommunityGuidelines,PrivacyPolicy,TermsOfService} from './LegalDocuments';
import { routeHref as resolveRoute, readRoute as parseRoute, defaultTab, type Route } from './navigation';
type Modal = {kind:'account'|'editProfile'|'about'|'terms'|'privacy'|'guidelines'|'delete'|'edit'|'repost'|'boost'|'disableTwoStep'; id?:string; type?:'post'|'reply'} | {kind:'report';id:string;type:'post'|'reply'|'profile'} | null;
const relative=(n:number)=>{const h=Math.max(0,Math.floor((Date.now()-n)/3600000));return h<1?'Just now':h<24?`${h}h ago`:`${Math.floor(h/24)}d ago`;};
type NoticeKind=NonNullable<Notice['kind']>;
function AdminRedirect(){useEffect(()=>{window.location.replace('https://admin.rebur.co/');},[]);return <main className="narrow-content">Opening Rebur Admin…</main>;}
function makeNotices(data:Data,actor:string,post:string,kind:NoticeKind,text:string,recipients:string[],created=Date.now()):Notice[]{
  return [...new Set(recipients)].filter(user=>user!==actor&&data.people.some(person=>person.id===user)&&notificationsEnabled(data,user,kind==='followRequest'?'follow':kind))
    .map(user=>({id:uid(),user,actor,post,kind,text,read:false,created}));
}
function PersonName({person}:{person?:Person}) {return <span className="repost-person"><strong>{person?.name||'Deleted profile'}</strong><span>@{person?.username||'unknown'}</span></span>;}
function Dialog({title,close,children,wide=false}:{title?:string;close:()=>void;children:ReactNode;wide?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{ref.current?.showModal();const el=ref.current;return()=>el?.close();},[]);
  return <dialog ref={ref} className={wide?'legal-dialog':''} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===ref.current)close();}} aria-label={title||'Compose'}><div className={`dialog-inner ${title?'':'dialog-inner-plain'}`}>{title&&<div className="dialog-heading"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Close dialog"><X size={20}/></button></div>}{!title&&<button className="icon-button plain-dialog-close" onClick={close} aria-label="Close dialog"><X size={20}/></button>}{children}</div></dialog>;
}
type ReplyViewProps={replies:Reply[];person:(id:string)=>Person|undefined;postMenu:(id:string,author:string,type:'post'|'reply')=>ReactNode;actions:(reply:Reply)=>ReactNode;onOpen:(id:string)=>void;onProfile:(id:string)=>void};
const compactNumber=(n:number)=>new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n);
function ReplyArticle({reply,detail=false,...v}:ReplyViewProps&{reply:Reply;detail?:boolean}) {
  return <article className={detail?'reply reply-detail':'reply'}>
    <button type="button" className="reply-author-avatar" aria-label={'View '+(v.person(reply.author)?.name||'reply author')+' profile'} onClick={()=>v.onProfile(reply.author)}><Avatar person={v.person(reply.author)} size="small"/></button>
    <div className="reply-main">
      <div className="reply-header"><button type="button" className="reply-author-profile" aria-label={'View @'+(v.person(reply.author)?.username||'unknown')+' profile'} onClick={()=>v.onProfile(reply.author)}><PersonName person={v.person(reply.author)}/></button><PostBylineMeta entry={reply} timeLabel={relative(reply.created)}/>{v.postMenu(reply.id,reply.author,'reply')}</div>
      <p>{detail?reply.text:<button type="button" className="reply-content-open" title={'Open reply by '+(v.person(reply.author)?.name||'author')} onClick={()=>v.onOpen(reply.id)}>{reply.text}</button>}</p>
      {v.actions(reply)}
    </div>
  </article>;
}
function ReplyEntry({reply,...v}:ReplyViewProps&{reply:Reply}) {
  const count=directReplies(v.replies,reply.id).length;
  const label=count+' '+(count===1?'reply':'replies');
  return <div className={'reply-entry '+(count?'has-replies':'')}>
    <ReplyArticle reply={reply} {...v}/>
    {count>0&&<button className="reply-open" aria-label={'Show '+label} onClick={()=>v.onOpen(reply.id)}>{label}<ArrowRight size={15}/></button>}
  </div>;
}
function ReplyPanel({postId,parentId,roots,originalPost,originalContext,scrollPositions,...v}:ReplyViewProps&{postId:string;parentId?:string;roots:Reply[];originalPost:ReactNode;originalContext:ReactNode;scrollPositions:Map<string,number>}) {
  const viewRef=useRef<HTMLDivElement>(null),selectedRef=useRef<HTMLDivElement>(null),historyRef=useRef<HTMLDivElement>(null);
  const parent=parentId?v.replies.find(reply=>reply.id===parentId):undefined;
  const ancestors=parent?conversationAncestors(v.replies,parent.id):[];
  const children=parent?directReplies(v.replies,parent.id):roots;
  useLayoutEffect(()=>{
    const panel=viewRef.current;
    if(!panel)return;
    const key=postId+':'+(parentId||'post'),saved=scrollPositions.get(key);
    if(!parentId&&saved===undefined)return()=>{scrollPositions.set(key,panel.scrollTop);};
    if(parentId)panel.focus({preventScroll:true});
    let userScrolled=false;
    const align=()=>{if(!userScrolled&&selectedRef.current)panel.scrollTop=saved??Math.max(0,selectedRef.current.offsetTop-12);};
    const markScrolled=()=>{userScrolled=true;};
    align();
    const observer=new ResizeObserver(align);
    if(historyRef.current)observer.observe(historyRef.current);
    observer.observe(panel);
    panel.addEventListener('wheel',markScrolled,{passive:true});panel.addEventListener('touchstart',markScrolled,{passive:true});panel.addEventListener('pointerdown',markScrolled,{passive:true});panel.addEventListener('keydown',markScrolled);
    return()=>{scrollPositions.set(key,panel.scrollTop);observer.disconnect();panel.removeEventListener('wheel',markScrolled);panel.removeEventListener('touchstart',markScrolled);panel.removeEventListener('pointerdown',markScrolled);panel.removeEventListener('keydown',markScrolled);};
  },[postId,parentId,scrollPositions]);
  const count=parent?replyDescendantCount(v.replies,parent.id):v.replies.length;
  return <div ref={viewRef} className="replies-panel conversation-panel" onScroll={event=>scrollPositions.set(postId+':'+(parentId||'post'),event.currentTarget.scrollTop)} tabIndex={0} aria-label={parent?'Reply conversation':'Post and replies'}>
    {parentId&&!parent?<div className="reply-empty">This reply is no longer available.</div>:<>
      {parent&&<div ref={historyRef} className="conversation-history">{originalContext}{ancestors.map(ancestor=><div className="replies-history-entry" key={ancestor.id}><ReplyArticle reply={ancestor} {...v}/></div>)}</div>}
      <div className={parent?'conversation-focal-content':undefined}>
        <div ref={selectedRef} className="conversation-selected">{parent?<ReplyArticle reply={parent} detail {...v}/>:originalPost}</div>
        <div className="conversation-replies-heading"><h3>Replies <span>{compactNumber(count)}</span></h3></div>
        {children.length?<div className="reply-list">{children.map(child=><ReplyEntry key={child.id} reply={child} {...v}/>)}</div>:<div className="reply-empty">No replies yet. Start the conversation.</div>}
      </div>
    </>}
  </div>;
}
const MAX_POST_MEDIA=8;
function AutoTextarea({value,onChange,onCaret,placeholder,label,autoFocus,maxLength,rows=1}:{value:string;onChange:(value:string)=>void;onCaret:(position:number)=>void;placeholder:string;label:string;autoFocus?:boolean;maxLength:number;rows?:number}) {
  const ref=useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(()=>{
    const element=ref.current;
    if(!element)return;
    element.style.height='auto';
    element.style.height=`${element.scrollHeight}px`;
  },[value,rows]);
  const caret=()=>onCaret(ref.current?.selectionStart??0);
  return <textarea ref={ref} className="create-post-body result-body" autoFocus={autoFocus} aria-label={label} placeholder={placeholder} value={value} rows={rows} maxLength={maxLength} onChange={e=>{onChange(e.target.value);caret();}} onSelect={caret} onFocus={caret}/>;
}
function ClampedPreviewText({text,maxLines,href,onOpen,className,anchorRef}:{text:string;maxLines:number;href:string;onOpen:()=>void;className:string;anchorRef?:{current:HTMLAnchorElement|null}}){
  return <a ref={anchorRef} className={className} href={href} onClick={event=>{
    if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onOpen();}
  }}><PreviewText text={text} maxLines={maxLines}/></a>;
}
// Feed preview: text is limited to PREVIEW_LINES lines in total, and the preview stops before a second image group.
function PostPreviewBody({groups,href,onOpen,transform,dataSaver,autoplay,repost,searchQuery}:{groups:PostGroup[];href:string;onOpen:()=>void;transform:(text:string,maxLines:number)=>ReactNode;dataSaver:boolean;autoplay:boolean;repost:boolean;searchQuery?:string}) {
  const shown=searchQuery?searchPreviewGroups(groups,searchQuery):previewGroups(groups);
  const searchTarget=searchQuery?searchPreviewTarget(shown,searchQuery):undefined;
  const firstText=useRef<HTMLAnchorElement>(null);
  const secondText=useRef<HTMLAnchorElement>(null);
  const [used,setUsed]=useState(PREVIEW_LINES);
  const [trimmedSearchLead,setTrimmedSearchLead]=useState('');
  const textCount=shown.filter(group=>group.type==='text').length;
  const key=shown.map(group=>group.type==='text'?group.text:group.attachments.map(item=>item.id).join(',')).join('|');
  const searchKey=`${key}\0${searchQuery||''}`;
  const trimSearchLead=!!searchQuery&&trimmedSearchLead===searchKey;
  useLayoutEffect(()=>{
    const el=firstText.current;
    if(textCount<2||!el)return;
    const measure=()=>{
      const style=getComputedStyle(el),lineHeight=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.8;
      const lines=Math.min(PREVIEW_LINES,Math.max(1,Math.round(el.clientHeight/lineHeight)));
      setUsed(lines);
      if(!searchQuery||!searchTarget)return;
      if(shown.find(group=>group.type==='text')===searchTarget){setTrimmedSearchLead('');return;}
      const currentSearchKey=`${key}\0${searchQuery}`;
      if(PREVIEW_LINES-lines<=0){setTrimmedSearchLead(currentSearchKey);return;}
      const next=secondText.current;
      if(!next)return;
      const bounds=next.getBoundingClientRect();
      const matches=[...next.querySelectorAll('.search-match')];
      const matchedTextVisible=matches.length>0&&matches.every(match=>{
        const rects=[...match.getClientRects()];
        return rects.length>0&&rects.every(rect=>rect.top>=bounds.top-0.5&&rect.bottom<=bounds.bottom+0.5);
      });
      setTrimmedSearchLead(matchedTextVisible?'':currentSearchKey);
    };
    measure();
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
    observer?.observe(el);
    return()=>observer?.disconnect();
  },[key,textCount,used,searchQuery]);
  let textIndex=0;
  return <>{(trimSearchLead?shown.slice(1):shown).map((group,index)=>{
    if(group.type==='media')return <MediaSet key={`media-${index}`} dataSaver={dataSaver} autoplay={autoplay} attachments={group.attachments} preview/>;
    const order=textIndex++;
    const lines=order===0?PREVIEW_LINES:Math.max(0,PREVIEW_LINES-used);
    if(lines===0)return null;
    if(!searchQuery)return <ClampedPreviewText key={`text-${index}`} text={group.text} maxLines={lines} href={href} onOpen={onOpen} className={`${repost?'result-body repost-comment':'result-body'} measured-preview`} anchorRef={order===0?firstText:order===1?secondText:undefined}/>;
    return <a key={`text-${index}`} ref={order===0?firstText:order===1?secondText:undefined} className={`${repost?'result-body repost-comment':'result-body'} measured-preview`} href={href} onClick={e=>{if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();onOpen();}}}>{transform(group.text,lines)}</a>;
  })}</>;
}
function EditBlocksForm({texts,hasMedia,onSave}:{texts:string[];hasMedia:boolean;onSave:(texts:string[])=>void}) {
  const MAX_POST_CHARS=postCharacterLimit();
  const [values,setValues]=useState(texts.length?texts:['']);
  const textLength=values.reduce((total,value)=>total+value.length,0);
  const valid=(hasMedia||values.some(value=>value.trim()))&&textLength<=MAX_POST_CHARS;
  return <form className="stack-form notes-composer edit-composer" onSubmit={e=>{e.preventDefault();if(valid)onSave(values.map(value=>value.trim()));}}>
    {values.map((value,index)=><textarea key={index} aria-label={values.length>1?`Edit text ${index+1} of ${values.length}`:'Edit post'} autoFocus={index===0} value={value} onChange={e=>setValues(current=>current.map((item,position)=>position===index?e.target.value:item))} rows={values.length>1?4:8} maxLength={Math.max(value.length,MAX_POST_CHARS-values.reduce((total,item,position)=>total+(position===index?0:item.length),0))}/>)}
    <div className="edit-composer-bottom"><small>{textLength.toLocaleString()} / {MAX_POST_CHARS.toLocaleString()}</small><button className="button primary" disabled={!valid}>Save changes</button></div>
  </form>;
}
function useDraft(key:string,initialValue='') {
  const [draft,setDraft]=useState(()=>({key,value:initialValue}));
  if(draft.key!==key)setDraft({key,value:initialValue});
  return [draft.key===key?draft.value:'',(value:string)=>setDraft({key,value})] as const;
}

export function clientLoader({request}:ClientLoaderFunctionArgs) {
  if(!LOCAL_TESTING_ENABLED&&isLocalPath(new URL(request.url).pathname))throw new Response('Not found',{status:404});
  return null;
}

export default function App() {
  const location=useLocation();
  const local=isLocalPath(location.pathname);
  return local?<LocalGate><PublicApp key="local" local/></LocalGate>:<PublicApp key="main" local={false}/>;
}

function PublicApp({local}:{local:boolean}) {
  const navigationType=useNavigationType();
  const routerLocation=useLocation();
  const navigate=useNavigate();
  const [initial]=useState(()=>{
    if(local){try{return loadLocalData();}catch{return {data:emptyData(),warning:'Browser storage is unavailable. Local changes cannot be saved.'};}}
    if(typeof window!=='undefined'){
      try{for(const key of Object.keys(localStorage))if(key.startsWith('rebur.')&&key!==LOCAL_DATA_KEY)localStorage.removeItem(key);}catch{/* The live app does not restore browser account data. */}
      void purgeLegacyMedia();
    }
    return {data:emptyData(),warning:undefined};
  });
  const [data,setData]=useState<Data>(initial.data);
  const [twoStepEnabled,setTwoStepEnabled]=useState(false);
  const signingOut=useRef(false);
  const [termsAcceptanceRequired,setTermsAcceptanceRequired]=useState(false);
  const [termsConsentChecked,setTermsConsentChecked]=useState(false);
  const [termsAcceptanceError,setTermsAcceptanceError]=useState('');
  const [storageError,setStorageError]=useState(initial.warning||'');
  useEffect(()=>{
    if(!local||initial.warning)return;
    try{localStorage.setItem(LOCAL_DATA_KEY,JSON.stringify(data));setStorageError('');}
    catch{setStorageError('Local storage is full or unavailable. Your latest changes have not been saved.');}
  },[data,local,initial.warning]);
  const [accountStateReady,setAccountStateReady]=useState(false);
  const route=parseRoute(data,routerLocation);
  const mediaUploadsEnabled=local||PUBLIC_MEDIA_UPLOADS_ENABLED;
  const MAX_POST_CHARS=postCharacterLimit(local);
  const draftAccount=(id:string)=>local?`local:${id}`:PUBLIC_MEDIA_UPLOADS_ENABLED?id:`text-only:${id}`;
  const clearPostDraft=(id:string)=>!local&&!PUBLIC_MEDIA_UPLOADS_ENABLED
    ?saveComposerDraft(draftAccount(id),[{id:uid(),type:'text',text:''}])
    :clearComposerDraft(draftAccount(id));
  const [query,setQuery]=useState(route.page==='search'?route.value:'');
  const [feedSearchOpen,setFeedSearchOpen]=useState(false);
  const [modal,setModal]=useState<Modal>(null);
  const [connectionList,setConnectionList]=useState<ConnectionList|null>(null);
  const [authVerification,setAuthVerification]=useState(false);
  const [analyticsOpenId,setAnalyticsOpenId]=useState<string|null>(null);
  const [menu,setMenu]=useState<'account'|null>(null);
  const [notificationsOpen,setNotificationsOpen]=useState(false);
  const [toast,setToast]=useState('');
  const [composing,setComposing]=useState(false);
  const [composeAfterAccount,setComposeAfterAccount]=useState(false);
  const [legacyPostDraft]=useState('');
  const [publishing,setPublishing]=useState(false);
  const mediaInput=useRef<HTMLInputElement>(null);
  const [postBody,setPostBody]=useDraft('rebur.post-content',legacyPostDraft);
  const [draftBlocks,setDraftBlocks]=useState<DraftBlock[]>(()=>[{id:uid(),type:'text',text:postBody}]);
  const draftBlocksRef=useRef(draftBlocks);draftBlocksRef.current=draftBlocks;
  const draftStorageReady=useRef<string|null>(null);
  const draftUploadTasks=useRef(new Map<string,Promise<string>>());
  const caretRef=useRef<{id:string;pos:number}|null>(null);
  const [focusBlock,setFocusBlock]=useState<string|null>(null);
  const [repliesPostId,setRepliesPostId]=useState<string|null>(null);
  const [replyDraft,setReplyDraft]=useDraft(`rebur.reply-draft.${repliesPostId||(route.page==='post'?route.value:'none')}`);
  const [replyParent,setReplyParent]=useState<string|null|undefined>();
  const [repliesOpen,setRepliesOpen]=useState(false);
  const [replyNav,setReplyNav]=useState<{stack:string[];depth:number}>({stack:[],depth:0});
  const [repliesHistory,setRepliesHistory]=useState<ReplyConversationHistory[]>([]);
  const repliesSwitchRequest=useRef<AbortController|null>(null);
  useEffect(()=>()=>repliesSwitchRequest.current?.abort(),[]);
  const replyScrollPositions=useRef(new Map<string,number>());
  const resetReplyNav=()=>{replyScrollPositions.current.clear();setReplyNav({stack:[],depth:0});};
  const [ai,setAi]=useState(false);
  const replyRef=useRef<HTMLTextAreaElement>(null);
  const menuRef=useRef<HTMLDivElement>(null);
  const preferences=getSettings(data);
  const me=data.people.find(p=>p.id===data.current);
  useEffect(()=>{if(!me?.id||draftStorageReady.current===me.id)return;let cancelled=false;draftStorageReady.current=null;loadComposerDraft(draftAccount(me.id)).then(async saved=>saved||(local?null:await loadComposerDraft(mediaUploadsEnabled?`text-only:${me.id}`:me.id))).then(saved=>{if(cancelled)return;if(saved?.length){const restored=mediaUploadsEnabled?saved:saved.filter(block=>block.type==='text');setDraftBlocks(normalizeDraft(restored));setPostBody(restored.flatMap(block=>block.type==='text'&&block.text?[block.text]:[]).join('\n'));}if(!saved?.length){setDraftBlocks([{id:uid(),type:'text',text:''}]);setPostBody('');}draftStorageReady.current=me.id;}).catch(()=>{if(!cancelled){draftStorageReady.current=me.id;setStorageError('Your post draft could not be restored from this device.');}});return()=>{cancelled=true;};},[me?.id]);
  useEffect(()=>{if(!me?.id||draftStorageReady.current!==me.id)return;const timer=window.setTimeout(()=>saveComposerDraft(draftAccount(me.id),draftBlocks).catch(()=>setStorageError('Your post draft could not be saved on this device.')),300);return()=>window.clearTimeout(timer);},[me?.id,draftBlocks]);
  const ensureDraftUpload=(block:Extract<DraftBlock,{type:'media'}>):Promise<string>=>{
    if(!mediaUploadsEnabled||local)return Promise.reject(new Error('Public media uploads are paused.'));
    const existing=draftUploadTasks.current.get(block.id);if(existing)return existing;
    const task=(async()=>{let uploadId=block.uploadId||'';if(!uploadId){const response=await fetch('/api/media/uploads',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({contentType:block.file.type,byteSize:block.file.size})});const started=await response.json().catch(()=>({}));if(!response.ok)throw new Error(started.error||'Could not start a media upload.');uploadId=started.uploadId;const savedBlocks=draftBlocksRef.current.map(item=>item.type==='media'&&item.id===block.id?{...item,uploadId}:item);draftBlocksRef.current=savedBlocks;setDraftBlocks(savedBlocks);await saveComposerDraft(draftAccount(me!.id),savedBlocks);}
      const statusResponse=await fetch('/api/media/uploads/'+uploadId,{credentials:'same-origin'});const status=await statusResponse.json().catch(()=>({}));if(!statusResponse.ok)throw new Error(status.error||'Could not check the saved upload.');
      if(status.state==='requested'){const resumed=await fetch('/api/media/uploads/'+uploadId+'/resume',{method:'POST',credentials:'same-origin'});const grant=await resumed.json().catch(()=>({}));if(!resumed.ok)throw new Error(grant.error||'Could not resume the saved upload.');if(grant.state==='requested'){const sent=await fetch(grant.uploadUrl,{method:'PUT',headers:grant.requiredHeaders,body:block.file});if(!sent.ok)throw new Error('Could not upload media to private storage.');const completed=await fetch('/api/media/uploads/complete',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({uploadId})});const result=await completed.json().catch(()=>({}));if(!completed.ok)throw new Error(result.error||'Could not finish the media upload.');}}
      return uploadId;
    })();draftUploadTasks.current.set(block.id,task);task.finally(()=>{if(draftUploadTasks.current.get(block.id)===task)draftUploadTasks.current.delete(block.id);}).catch(()=>undefined);return task;
  };
  useEffect(()=>{if(!mediaUploadsEnabled||!me?.id||!isPublicServer()||draftStorageReady.current!==me.id)return;for(const block of draftBlocks)if(block.type==='media')void ensureDraftUpload(block).catch(error=>setToast(error instanceof Error?error.message:'Could not resume the saved media upload.'));},[me?.id,draftBlocks]);
  const setTwoStep=async(enabled:boolean,password?:string)=>{
    if(local){
      if(!enabled&&password!==LOCAL_TEST_PASSCODE)throw new Error('Incorrect local test passcode.');
      setTwoStepEnabled(enabled);
      setToast('Two-step verification preview updated.');
      return;
    }
    const response=await fetch('/api/auth/two-step',{
      method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},
      body:JSON.stringify({enabled,password}),
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||'Could not update sign-in security.');
    setTwoStepEnabled(result.enabled===true);
    setToast(result.enabled?'Email verification codes are now required at sign-in.':'Email verification codes are turned off.');
  };
  const requestTwoStepChange=(enabled:boolean)=>{
    if(!enabled){setModal({kind:'disableTwoStep'});return;}
    void setTwoStep(true).catch(error=>setToast(error.message||'Could not update sign-in security.'));
  };
  useEffect(()=>{if(!isPublicServer())return;let cancelled=false;fetch('/api/posts?limit=100',{credentials:'same-origin'}).then(response=>response.ok?response.json():null).then(payload=>{if(!cancelled)setData(current=>mergePublicContent(current,payload));}).catch(()=>undefined);return()=>{cancelled=true;};},[]);
  useEffect(()=>{if(local)return;let cancelled=false;fetch('/api/auth/session',{credentials:'same-origin'}).then(response=>response.ok?response.json():null).then(async payload=>{const user=payload?.user;if(cancelled||!user)return;setTwoStepEnabled(user.twoStepEnabled===true);setTermsAcceptanceRequired(user.termsAccepted!==true);setTermsConsentChecked(false);setData(current=>{const existing=current.people.find(person=>person.id===user.id);const account:Person=existing?{...existing,name:user.name,username:user.username,bio:user.bio||'',avatarId:user.avatarId,avatarReview:user.avatarReview}:{id:user.id,name:user.name,username:user.username,bio:user.bio||'',avatarId:user.avatarId,avatarReview:user.avatarReview,color:'sage'};return {...current,people:existing?current.people.map(person=>person.id===account.id?account:person):[...current.people,account],current:account.id,settings:{...current.settings,[user.id]:{...current.settings?.[user.id],privateAccount:user.privateAccount,allowCrawling:user.allowCrawling,allowReplies:user.allowReplies,allowMentions:user.allowMentions,postAudience:user.postAudience}}};});try{const response=await fetch('/api/posts?limit=100',{credentials:'same-origin'});if(response.ok){const content=await response.json();if(!cancelled)setData(current=>mergePublicContent(current,content));}}catch{}}).catch(()=>undefined);return()=>{cancelled=true;};},[]);
  useEffect(()=>{
    if(!data.current||!isPublicServer())return;
    const controller=new AbortController();
    const accountId=data.current;
    void fetch('/api/auth/session',{signal:controller.signal}).then(response=>response.ok?response.json():null).then(payload=>{
      const user=payload?.user;
      if(controller.signal.aborted||user?.id!==accountId)return;
      setTermsAcceptanceRequired(user.termsAccepted!==true);
      setData(current=>current.current!==accountId?current:{
        ...current,people:current.people.map(person=>person.id===accountId
          ?{...person,avatarId:user.avatarId,avatarReview:user.avatarReview}:person)
      });
    }).catch(()=>{});
    return ()=>controller.abort();
  },[data.current,modal?.kind==='editProfile']);
  useEffect(()=>{if(!isPublicServer()||!data.current)return;let cancelled=false;fetch('/api/social',{credentials:'same-origin'}).then(response=>response.ok?response.json():null).then(payload=>{if(cancelled||!payload)return;setData(current=>{const follows:Record<string,string[]>={};for(const edge of payload.follows||[])(follows[edge.requester]||= []).push(edge.recipient);const blocks:Record<string,string[]>={};for(const edge of payload.blocks||[])if(edge.blocker===current.current)(blocks[edge.blocker]||=[]).push(edge.blocked);const incoming=(payload.requests||[]).map((request:{requester:string;recipient:string;created:number;person:Person})=>({requester:request.requester,recipient:request.recipient,created:request.created}));const people=new Map(current.people.map(person=>[person.id,person]));for(const request of payload.requests||[])people.set(request.person.id,{...people.get(request.person.id),...request.person,color:'sage'});return {...current,follows,blocks,followRequests:incoming,people:[...people.values()]};});}).catch(()=>undefined);return()=>{cancelled=true;};},[data.current]);
  useEffect(()=>{if(!isPublicServer()||route.page!=='profile'||!route.value)return;let cancelled=false;fetch(`/api/profiles/${encodeURIComponent(route.value)}`,{credentials:'same-origin'}).then(response=>response.ok?response.json():null).then(payload=>{if(cancelled||!payload?.profile)return;const remote=payload.profile;setData(current=>{const account:Person={id:remote.id,name:remote.name,username:remote.username,bio:remote.bio||'',avatarId:remote.avatarId,avatarReview:remote.avatarReview,color:'sage',followers:remote.followers,followingCount:remote.following,postCount:remote.posts};return {...current,people:[...current.people.filter(item=>item.id!==account.id),account],settings:{...current.settings,[account.id]:{...current.settings?.[account.id],privateAccount:remote.privateAccount,allowCrawling:remote.allowCrawling,allowReplies:remote.allowReplies,allowMentions:remote.allowMentions,postAudience:remote.postAudience}}};});}).catch(()=>undefined);return()=>{cancelled=true;};},[route.page,route.value]);
  useEffect(()=>{if(!isPublicServer()||route.page!=='search'||!route.value.startsWith('@'))return;let cancelled=false;fetch(`/api/profiles?q=${encodeURIComponent(route.value.slice(1))}`,{credentials:'same-origin'}).then(response=>response.ok?response.json():null).then(payload=>{if(cancelled||!payload?.profiles)return;setData(current=>{const people=new Map(current.people.map(person=>[person.id,person]));for(const remote of payload.profiles)people.set(remote.id,{id:remote.id,name:remote.name,username:remote.username,bio:remote.bio||'',avatarId:remote.avatarId,avatarReview:remote.avatarReview,color:'sage',followers:remote.followers,followingCount:remote.following,postCount:remote.posts});return {...current,people:[...people.values()]};});}).catch(()=>undefined);return()=>{cancelled=true;};},[route.page,route.value]);
  useEffect(()=>{
    if(!isPublicServer()||route.page!=='post'||!/^[0-9a-f-]{36}$/i.test(route.value))return;
    const controller=new AbortController();
    fetch('/api/posts?'+new URLSearchParams({post:route.value,limit:'1'}),{credentials:'same-origin',signal:controller.signal}).then(response=>response.ok?response.json():null)
      .then(payload=>{if(!controller.signal.aborted)setData(current=>payload&&Array.isArray(payload.posts)&&!payload.posts.some((post:{id:string})=>post.id===route.value)?removePost(current,route.value):mergePublicContent(current,payload));}).catch(()=>undefined);
    return()=>controller.abort();
  },[route.page,route.value,data.current]);
  const person=(id:string)=>data.people.find(p=>p.id===id);
  const latestData=useRef(data);
  latestData.current=data;
  const visibleRows=useMemo(()=>filterMutedContent(data,preferences.mutedWords),[data.posts,data.replies,data.current,data.follows,data.blocks,data.settings,preferences.mutedWords]);
  const visibleContentData={...data,posts:visibleRows.posts,replies:visibleRows.replies};
  const routeHref=(target:Route)=>resolveRoute(latestData.current,target,local?LOCAL_PREFIX:'');
  const blocked=me?data.blocks[me.id]||[]:[];
  const notices=data.notices.filter(n=>n.user===me?.id&&!blocked.includes(n.actor));
  const unread=notices.filter(n=>!n.read).length;
  const profile=data.people.find(p=>p.username===route.value.toLowerCase().replace(/^@/,''));
  const discovery=useDiscovery({page:route.page,query:route.value,viewer:data.current,authorId:route.page==='profile'?profile?.id:undefined,onContent:payload=>setData(current=>mergePublicContent(current,payload))});
  const searchPostCandidates=useMemo(()=>route.page==='search'&&discovery.ids?visibleRows.posts.filter(post=>discovery.ids!.includes(post.id)):visibleRows.posts,[visibleRows.posts,route.page,discovery.ids]);
  const searchData={...data,posts:searchPostCandidates,replies:visibleRows.replies};
  const searchIndex=useMemo(()=>buildConversationIndex(searchData),[searchData.posts,searchData.replies,searchData.blocks,searchData.current]);
  // Keep telemetry from moving results while someone is reading the list.
  const results=useMemo(()=>searchConversations(searchData,route.value,searchIndex),[routerLocation.key,data.current,route.value,searchIndex,data.likes,data.dislikes,data.saves,data.blocks,data.reposts,data.replies,data.settings]);
  const resultCount=route.value.startsWith('@')?data.people.filter(p=>p.username.includes(route.value.slice(1).toLowerCase())&&!blocked.includes(p.id)).length:results.length;
  const rawPost=route.page==='post'?data.posts.find(item=>item.id===route.value):undefined;
  const post=visibleContentData.posts.find(p=>p.id===route.value);
  const repliesPost=repliesPostId?visibleContentData.posts.find(p=>p.id===repliesPostId):route.page==='post'?post:undefined;
  const robots=local?'noindex, nofollow':indexingDirective(data,route.page==='profile'?profile?.id:rawPost?.author,rawPost);
  const [guestViewer]=useState(guestViewerId);
  const viewer=data.current?`person:${data.current}`:guestViewer;
  const viewedPost=useRef<string|null>(null);
  const visiblePostId=route.page==='post'&&post&&!blocked.includes(post.author)?post.id:null;
  useEffect(()=>{
    if(!visiblePostId){viewedPost.current=null;return;}
    const opening=`${viewer}/${visiblePostId}`;
    if(viewedPost.current===opening)return;
    viewedPost.current=opening;
    setData(d=>recordPostView(d,visiblePostId,viewer));
  },[visiblePostId,viewer]);
  const feedCandidates=useMemo(()=>discovery.ids&&route.page!=='search'?visibleRows.posts.filter(post=>discovery.ids!.includes(post.id)):visibleRows.posts,[visibleRows.posts,discovery.ids,route.page]);
  const feedData={...data,posts:feedCandidates,replies:visibleRows.replies};
  const followingPosts=useMemo(()=>feedEntries(feedData,true),[feedCandidates,data.follows,data.blocks,data.current]);
  const forYouPosts=useMemo(()=>personalizedFeed(feedData).map(post=>({post,created:post.created})),[routerLocation.key,data.current,feedCandidates,data.likes,data.dislikes,data.saves,data.follows,data.blocks,data.reposts,data.replies,data.settings]);
  const listContext=route.page==='search'&&!route.value.startsWith('@')?searchContext(route.value):route.page==='for-you'?'feed':route.page==='following'?'following':null;
  const rankedPosts=route.page==='search'?results:(route.page==='following'?followingPosts:forYouPosts).map(e=>e.post);
  const clickedPlacement=useRef<{post:string;context:string;position:number}|null>(null);
  const [boostClock,setBoostClock]=useState(Date.now);
  useEffect(()=>{if(!local||!(data.boosts||[]).some(b=>b.status==='preview'))return;const timer=setInterval(()=>setBoostClock(Date.now()),60_000);return()=>clearInterval(timer);},[local,data.boosts]);
  const entry=(routerLocation.state as {entry?:EntryContext}|null)?.entry;
  useEngagement({viewer,context:listContext,locationKey:routerLocation.key,listKey:rankedPosts.map(p=>p.id).join('|')+JSON.stringify(data.boosts||[])+boostClock,postId:visiblePostId,readingMs:post?readingThresholdMs(post,data.posts.find(p=>p.id===post.quotedPost&&!blocked.includes(p.author))):15000,entry,setData});

  useEffect(()=>{
    const media=window.matchMedia('(prefers-color-scheme: dark)');
    const apply=()=>{const theme=preferences.theme==='system'?(media.matches?'dark':'light'):preferences.theme;document.documentElement.dataset.theme=theme;document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='dark'?'#171717':'#ffffff');};
    apply();media.addEventListener('change',apply);
    document.documentElement.dataset.readingSize=preferences.readingSize;
    document.documentElement.dataset.reducedMotion=String(preferences.reducedMotion);
    return()=>media.removeEventListener('change',apply);
  },[preferences.theme,preferences.readingSize,preferences.reducedMotion]);
  useEffect(()=>{
    if(!isPublicServer()||!data.current||termsAcceptanceRequired){setAccountStateReady(false);return;}
    let cancelled=false;setAccountStateReady(false);
    fetch('/api/account/state',{credentials:'same-origin'}).then(async response=>{const payload=response.ok?await response.json():null;if(!response.ok)throw new Error('Could not load account preferences.');if(cancelled||!payload)return;const state=payload.state||{};setData(current=>{if(current.current!==data.current)return current;const user=data.current!,previous=current.notices.filter(item=>item.user!==user),noticeRows=Array.isArray(state.notices)?state.notices.map((item:Notice)=>({...item,user})):[],dislikes=Object.fromEntries((state.dislikes||[]).map((id:string)=>[id,[user]])),reposts=isPublicServer()?[]:(Array.isArray(state.reposts)?state.reposts.map((item:any)=>({...item,user})):[]),repostPosts=reposts.filter((item:any)=>!current.posts.some(post=>post.id===item.id)).map((item:any)=>({id:item.id,author:user,text:item.comment||'',topic:'',created:item.created,quotedPost:item.post}));return {...current,settings:{...current.settings,[user]:{...current.settings?.[user],...(state.settings||{})}},preferences:{...current.preferences,[user]:state.homepage||'home'},saves:{...current.saves,[user]:Array.isArray(state.saves)?state.saves:[]},dislikes,engagement:Array.isArray(state.engagement)?state.engagement:[],notices:[...previous,...noticeRows],reposts,posts:[...repostPosts,...current.posts]};});setAccountStateReady(true);}).catch(()=>{if(!cancelled)setStorageError('Could not load account data from Rebur. Your changes will not be saved until the connection is restored.');});
    return()=>{cancelled=true;};
  },[data.current,termsAcceptanceRequired]);
  useEffect(()=>{
    if(!isPublicServer()||!data.current)return;
    let cancelled=false;
    const load=()=>fetch('/api/notifications?limit=100',{credentials:'same-origin'})
      .then(response=>response.ok?response.json():null)
      .then(payload=>{
        if(cancelled||!payload?.notices)return;
        setData(current=>{
          const user=current.current;if(!user)return current;
          const remoteIds=new Set<string>(payload.notices.map((notice:{id:string})=>notice.id));
          const people=new Map(current.people.map(person=>[person.id,person]));
          for(const notice of payload.notices)if(notice.person)people.set(notice.person.id,{...notice.person,bio:people.get(notice.person.id)?.bio||'',color:'sage'});
          const notices:Notice[]=payload.notices.map((notice:any)=>({...notice,user}));
          return {...current,people:[...people.values()],notices:[...current.notices.filter(notice=>notice.user!==user||!remoteIds.has(notice.id)),...notices]};
        });
      }).catch(()=>undefined);
    void load();const timer=window.setInterval(()=>void load(),60_000);
    return()=>{cancelled=true;window.clearInterval(timer);};
  },[data.current]);
  const accountStateWriter=useRef<ReturnType<typeof createStateWriter>|null>(null);
  useEffect(()=>{
    if(!accountStateReady||termsAcceptanceRequired||!isPublicServer()||!data.current)return;
    const writer=createStateWriter((body,signal)=>fetch('/api/account/state',{method:'PUT',credentials:'same-origin',headers:{'content-type':'application/json'},body,signal}),setStorageError);
    accountStateWriter.current=writer;
    return()=>{writer.dispose();if(accountStateWriter.current===writer)accountStateWriter.current=null;};
  },[data.current,accountStateReady,termsAcceptanceRequired]);
  useEffect(()=>{
    if(!accountStateWriter.current||!data.current)return;
    const account=data.current,settings=getSettings(data,account);
    const safeSettings=Object.fromEntries(Object.entries(settings).filter(([key])=>!['privateAccount','allowCrawling','allowReplies','allowMentions','postAudience'].includes(key)));
    const state={settings:safeSettings,homepage:data.preferences?.[account]||'home',saves:data.saves[account]||[],dislikes:Object.entries(data.dislikes||{}).filter(([,users])=>users.includes(account)).map(([id])=>id),engagement:(data.engagement||[]).filter(event=>event.viewer===`person:${account}`).slice(-2000),notices:data.notices.filter(item=>item.user===account&&/^[0-9a-f-]{36}$/i.test(item.post)),reposts:[]};
    accountStateWriter.current.update(JSON.stringify(state));
  },[data,accountStateReady,termsAcceptanceRequired]);
  useEffect(()=>{
    const next=parseRoute(latestData.current,routerLocation);
    const current=`${routerLocation.pathname}${routerLocation.search}${routerLocation.hash}`;
    const legacy=routerLocation.pathname==='/following'||routerLocation.hash||routerLocation.pathname.startsWith('/profile/')||next.page==='post';
    const canonical=legacy?routeHref(next):current;
    if(current!==canonical)void navigate(canonical,{replace:true,state:routerLocation.state});
  },[routerLocation,data.posts,data.people,navigate]);
  const openedReplyLocation=useRef<string|null>(null);
  useEffect(()=>{
    openedReplyLocation.current=null;repliesSwitchRequest.current?.abort();setRepliesHistory([]);
    setConnectionList(null);setComposing(false);setReplyParent(undefined);setRepliesOpen(false);setRepliesPostId(null);setMenu(null);setNotificationsOpen(false);
    resetReplyNav();setFeedSearchOpen(false);if(navigationType!=='POP')window.scrollTo(0,0);
  },[routerLocation.key,navigationType]);
  useEffect(()=>{
    const replyId=route.replyId||(routerLocation.state as {replyId?:string}|null)?.replyId;
    if(route.page!=='post'||!post||!replyId||openedReplyLocation.current===routerLocation.key)return;
    const reply=visibleContentData.replies.find(reply=>reply.id===replyId&&reply.post===post.id&&!blocked.includes(reply.author));
    if(!reply)return;
    openedReplyLocation.current=routerLocation.key;setRepliesOpen(true);setRepliesPostId(post.id);setReplyNav({stack:[reply.id],depth:1});
  },[routerLocation.key,routerLocation.state,route.page,route.replyId,post,visibleContentData.replies]);
  useEffect(()=>{setQuery(route.page==='search'?route.value:'');},[route.page,route.value]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),4000);return()=>clearTimeout(timer);},[toast]);
  useEffect(()=>{function close(e:PointerEvent){if(menuRef.current&&!menuRef.current.contains(e.target as Node))setMenu(null);}function escape(e:KeyboardEvent){if(e.key==='Escape')setMenu(null);}document.addEventListener('pointerdown',close);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',escape);};},[]);
  useEffect(()=>{document.title=route.page==='post'&&post?`${excerptOf(post)} — Rebur`:route.page==='search'?`${route.value} — Rebur`:route.page==='settings'?'Settings — Rebur':'Rebur';},[route,post]);
  const noteClick=(id:string):EntryContext|undefined=>{
    if(!listContext)return;
    const placement=clickedPlacement.current?.post===id?clickedPlacement.current:null;
    const position=placement?.position??rankedPosts.findIndex(p=>p.id===id);
    if(position<0)return;
    const entry={context:placement?.context||listContext,position},at=Date.now();
    setData(d=>recordEngagement(recordEngagement(d,{post:id,viewer,...entry,kind:'impression',at}),{post:id,viewer,...entry,kind:'click',at}));
    return entry;
  };
  const go=(page:string,value='',username?:string,trackClick=true,replyId?:string)=>{
    repliesSwitchRequest.current?.abort();
    const followProfile=page==='post'&&value.startsWith('profile:')?person(value.slice('profile:'.length)):undefined;
    const destinationPage=followProfile?'profile':page;
    const destinationValue=followProfile?.username||value;
    const target=routeHref({page:destinationPage,value:destinationValue,username,replyId});
    const entry=destinationPage==='post'&&trackClick?noteClick(destinationValue):undefined;
    const current=`${routerLocation.pathname}${routerLocation.search}${routerLocation.hash}`;
    const state={reburCanGoBack:true,entry,replyId};
    if(current!==target)void navigate(target,{state});
    setMenu(null);setNotificationsOpen(false);setComposing(false);setReplyParent(undefined);setRepliesOpen(false);setRepliesPostId(null);
    resetReplyNav();setFeedSearchOpen(false);window.scrollTo(0,0);
  };
  const back=()=>{
    const state=routerLocation.state as {reburCanGoBack?:boolean;settingsParent?:string}|null;
    if(route.page==='settings'&&route.value){
      const root=routeHref({page:'settings',value:''});
      if(state?.settingsParent===root&&window.history.state?.idx>0)void navigate(-1);
      else void navigate(root,{replace:true,state:{...state,settingsParent:undefined}});
      return;
    }
    if(state?.reburCanGoBack&&window.history.state?.idx>0)void navigate(-1);
    else void navigate(routeHref({page:defaultTab(data),value:''}),{replace:true});
  };
  const openSettingsSection=(value:string)=>{
    if(!value){back();return;}
    void navigate(routeHref({page:'settings',value}),{state:{...routerLocation.state,reburCanGoBack:true,settingsParent:routeHref({page:'settings',value:''})}});
  };
  const saveProfile=async(name:string,bio:string,avatarId?:string|null)=>{
    if(!me)return;
    let photo:Partial<Person>=avatarId===undefined?{}:{avatarId};
    if(!local){
      const response=await fetch('/api/profile',{
        method:'PATCH',credentials:'same-origin',headers:{'content-type':'application/json'},
        body:JSON.stringify({name,bio,avatarId})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Could not save your profile.');
      photo={avatarId:result.profile.avatarId,avatarReview:result.profile.avatarReview};
    }
    const update=(current:Data)=>({
      ...current,
      people:current.people.map(person=>person.id===me.id?{...person,name,bio,...photo}:person)
    });
    if(local){
      if(initial.warning)throw new Error(initial.warning);
      localStorage.setItem(LOCAL_DATA_KEY,JSON.stringify(update(latestData.current)));
    }
    setData(update);
    if(local&&avatarId!==undefined&&me.avatarId?.startsWith('local-')&&me.avatarId!==avatarId)
      void removeLocalMedia(me.avatarId).catch(()=>{});
    setModal(current=>current?.kind==='editProfile'?null:current);
    setToast(photo.avatarReview==='pending'&&avatarId?'Profile saved. Your new photo is awaiting review.':'Profile updated.');
  };
  const setHomepage=(value:string)=>{if(!me||(value!=='home'&&value!=='for-you'))return;setData(d=>({...d,preferences:{...d.preferences,[me.id]:value}}));};
  const exportAccount=async()=>{
    try{
      let blob:Blob;
      if(local)blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
      else{
        if(!isPublicServer())throw new Error('Account export is available when signed in on Rebur.');
        const response=await fetch('/api/account/export',{credentials:'same-origin'});
        if(!response.ok)throw new Error('Could not export your account data.');
        blob=await response.blob();
      }
      const url=URL.createObjectURL(blob),anchor=document.createElement('a');
      anchor.href=url;anchor.download=`rebur-${local?'local':'account'}-export-${new Date().toISOString().slice(0,10)}.json`;anchor.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);setToast(local?'Your local test data export is ready.':'Your account export is ready.');
    }catch(error){setToast(error instanceof Error?error.message:'Could not export your data.');}
  };
  const needAccount=()=>{if(me)return true;setModal({kind:'account'});return false;};
  const mentionsAllowed=(text:string)=>{
    const mentioned=new Set(mentionsInText(data,text));
    const disallowed=data.people.find(candidate=>mentioned.has(candidate.id)&&!canMentionUser(data,me?.id||'',candidate.id));
    if(!disallowed)return true;
    setToast(`@${disallowed.username} does not allow mentions from your account.`);
    return false;
  };
  const newlyMentionedNotices=(d:Data,text:string,previousText:string,postId:string)=>{
    const already=new Set(mentionsInText(d,previousText));
    const added=mentionsInText(d,text).filter(user=>!already.has(user));
    return makeNotices(d,me!.id,postId,'mention',`${me!.name} mentioned you in an update.`,added);
  };
  const saveEditedText=(id:string,type:'post'|'reply',text:string,contentBlocks?:({type:'text';text:string}|{type:'media';position:number})[])=>{
    if(!mentionsAllowed(text))return;
    const remotePost=type==='post'?data.posts.find(post=>post.id===id&&post.author===me?.id&&post.serverBacked):undefined;
    const remoteReply=type==='reply'?data.replies.find(reply=>reply.id===id&&reply.author===me?.id&&reply.serverBacked):undefined;
    if(isPublicServer()&&(remotePost||remoteReply)){
      void (async()=>{try{const response=await fetch(type==='post'?`/api/posts/${id}`:`/api/replies/${id}`,{method:'PATCH',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({text,...(contentBlocks?{contentBlocks}:{})})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||`Could not update ${type}.`);const published=result.status==='published'||result.post?.status==='published';if(published){setData(d=>{const updated=type==='post'?{...d,posts:d.posts.map(post=>post.id===id?{...post,text,edited:true,...(contentBlocks?{blocks:contentBlocks.flatMap((block):PostBlock[]=>{if(block.type==='text')return [block];const attachment=post.attachments?.[block.position]||attachmentsOf(post)[block.position];return attachment?[{type:'media',attachment}]:[];})}:{})}:post)}:{...d,replies:d.replies.map(reply=>reply.id===id?{...reply,text,edited:true}:reply)};return {...updated,notices:[...updated.notices,...newlyMentionedNotices(d,text,(remotePost||remoteReply)!.text,type==='post'?id:(remoteReply as Reply).post)]};});}else{setData(d=>type==='post'?({...d,posts:d.posts.filter(post=>post.id!==id)}):({...d,replies:d.replies.filter(reply=>reply.id!==id)}));if(route.page==='post'&&route.value===id)go('profile',me!.username);}setModal(null);setToast(result.message||`${type==='post'?'Post':'Reply'} updated.`);}catch(error){setToast(error instanceof Error?error.message:`Could not update ${type}.`);}})();return;
    }
    setData(d=>{
      const previous=type==='post'?d.posts.find(post=>post.id===id&&post.author===me?.id):d.replies.find(reply=>reply.id===id&&reply.author===me?.id);
      const postId=type==='post'?id:d.replies.find(reply=>reply.id===id)?.post;
      if(!previous||!postId)return d;
      const updated=type==='post'?{...d,posts:d.posts.map(post=>post.id===id&&post.author===me?.id?{...post,text,edited:true}:post)}:{...d,replies:d.replies.map(reply=>reply.id===id&&reply.author===me?.id?{...reply,text,edited:true}:reply)};
      return {...updated,notices:[...updated.notices,...newlyMentionedNotices(d,text,previous.text,postId)]};
    });
    setModal(null);setToast('Changes saved.');
  };
  const saveEditedBlocks=(id:string,texts:string[])=>{
    const text=texts.join('\n');
    if(!mentionsAllowed(text))return;
    const remotePost=data.posts.find(post=>post.id===id&&post.author===me?.id&&post.serverBacked);
    if(remotePost){let next=0,mediaPosition=0;const hadText=(remotePost.blocks||[]).some(block=>block.type==='text');const contentBlocks=(remotePost.blocks||[]).flatMap((block):({type:'text';text:string}|{type:'media';position:number})[]=>{if(block.type==='text'){const value=texts[next++];return value?[{type:'text' as const,text:value}]:[];}return [{type:'media' as const,position:mediaPosition++}];});if(!hadText&&texts[0])contentBlocks.unshift({type:'text',text:texts[0]});saveEditedText(id,'post',text,contentBlocks);return;}
    setData(d=>{
      const post=d.posts.find(item=>item.id===id&&item.author===me?.id);
      if(!post)return d;
      let next=0;
      const hadText=(post.blocks||[]).some(block=>block.type==='text');
      const kept:PostBlock[]=(post.blocks||[]).flatMap((block):PostBlock[]=>{
        if(block.type!=='text')return [block];
        const value=texts[next++];
        return value?[{type:'text' as const,text:value}]:[];
      });
      const blocks:PostBlock[]=hadText?kept:[...(texts[0]?[{type:'text' as const,text:texts[0]}]:[]),...kept];
      const updated={...d,posts:d.posts.map(item=>item.id===id&&item.author===me?.id?{...item,text:blocksSummary(blocks).text,blocks,edited:true}:item)};
      return {...updated,notices:[...updated.notices,...newlyMentionedNotices(d,text,post.text,id)]};
    });
    setModal(null);setToast('Changes saved.');
  };
  const deleteOwnPost=async(id:string)=>{
    const post=data.posts.find(item=>item.id===id&&item.author===me?.id);if(!post)return;
    if(post.serverBacked&&isPublicServer()){
      try{const response=await fetch(`/api/posts/${id}`,{method:'DELETE',credentials:'same-origin'});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not delete post.');}
      catch(error){setToast(error instanceof Error?error.message:'Could not delete post.');return;}
    }
    if(post.attachments?.length)void Promise.allSettled(attachmentsOf(post).map(attachment=>removeMedia(attachment.id)));
    setData(current=>removePost(current,id));setModal(null);
    if(route.page==='post'&&route.value===id){if(window.history.state?.idx>0)back();else if(me)go('profile',me.username);}
    setToast('Post deleted.');
  };
  const deleteOwnReply=async(id:string)=>{
    const reply=data.replies.find(item=>item.id===id&&item.author===me?.id);if(!reply)return;
    if(reply.serverBacked&&isPublicServer()){
      try{const response=await fetch(`/api/replies/${id}`,{method:'DELETE',credentials:'same-origin'});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not delete reply.');}
      catch(error){setToast(error instanceof Error?error.message:'Could not delete reply.');return;}
    }
    setData(current=>{const removed=new Set([id]);let changed=true;while(changed){changed=false;for(const item of current.replies)if(item.parent&&removed.has(item.parent)&&!removed.has(item.id)){removed.add(item.id);changed=true;}}return {...current,posts:current.posts.filter(post=>!post.quotedReply||!removed.has(post.quotedReply)),replies:current.replies.filter(item=>!removed.has(item.id)),likes:Object.fromEntries(Object.entries(current.likes).filter(([key])=>!removed.has(key)))};});setModal(null);setToast('Reply deleted.');
  };
  const search=(e?:FormEvent,text=query)=>{e?.preventDefault();if(text.trim())go('search',text.trim());};
  const surprise=()=>{const choices=surpriseCandidates(visibleContentData,query);const choice=chooseSurpriseCandidate(visibleContentData,choices);if(choice)go('search',choice);else setToast('There are no post prompts to explore yet.');};
  const like=(id:string)=>{if(!needAccount())return;const serverReply=data.replies.find(reply=>reply.id===id&&reply.serverBacked);if(isPublicServer()&&serverReply){const liked=!!serverReply.serverLiked;fetch('/api/replies/'+id+'/likes',{method:liked?'DELETE':'POST',credentials:'same-origin'}).then(async response=>{const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not update reply like.');setData(current=>({...current,replies:current.replies.map(reply=>reply.id===id?{...reply,serverLiked:result.liked,serverLikeCount:Number(result.count)}:reply),likes:{...current.likes,[id]:result.liked?[...new Set([...(current.likes[id]||[]),me!.id])]:(current.likes[id]||[]).filter(user=>user!==me!.id)},dislikes:result.liked?{...current.dislikes,[id]:(current.dislikes?.[id]||[]).filter(user=>user!==me!.id)}:current.dislikes}));}).catch(error=>setToast(error.message||'Could not update reply like.'));return;}setData(d=>{const already=(d.likes[id]||[]).includes(me!.id);const next=replyFeedback(d,id,me!.id,'like');const post=d.posts.find(item=>item.id===id),reply=d.replies.find(item=>item.id===id),replyPost=reply?d.posts.find(item=>item.id===reply.post):undefined,target=post||replyPost,recipient=post?.author||reply?.author;return !already&&target&&recipient?{...next,notices:[...d.notices,...makeNotices(d,me!.id,target.id,'like',`${me!.name} liked your ${reply?'reply':'post'}.`,[recipient])]}:next;});};
  const vote=(id:string,direction:'like'|'dislike')=>{if(!needAccount())return;const serverPost=data.posts.find(item=>item.id===id&&item.serverBacked);if(direction==='dislike'&&isPublicServer()&&serverPost&&isLiked(id)){fetch('/api/posts/'+id+'/likes',{method:'DELETE',credentials:'same-origin'}).then(async response=>{const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not update feedback.');setData(current=>{const next=votePost(current,id,me!.id,'dislike');return {...next,posts:next.posts.map(item=>item.id===id?{...item,serverLiked:false,serverLikeCount:Number(result.count)}:item)};});}).catch(error=>setToast(error.message||'Could not update feedback.'));return;}if(direction==='like'&&isPublicServer()&&serverPost){const liked=isLiked(id);fetch('/api/posts/'+id+'/likes',{method:liked?'DELETE':'POST',credentials:'same-origin'}).then(async response=>{const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not update like.');setData(current=>({...current,posts:current.posts.map(item=>item.id===id?{...item,serverLiked:result.liked,serverLikeCount:Number(result.count)}:item),dislikes:result.liked?{...current.dislikes,[id]:(current.dislikes?.[id]||[]).filter(user=>user!==me!.id)}:current.dislikes,likes:{...current.likes,[id]:result.liked?[...new Set([...(current.likes[id]||[]),me!.id])]:((current.likes[id]||[]).filter(person=>person!==me!.id))}}));}).catch(error=>setToast(error.message||'Could not update like.'));return;}setData(d=>{const wasLiked=(d.likes[id]||[]).includes(me!.id);const next=votePost(d,id,me!.id,direction);const target=d.posts.find(post=>post.id===id);return direction==='like'&&!wasLiked&&target?{...next,notices:[...next.notices,...makeNotices(d,me!.id,id,'like',`${me!.name} liked your post.`,[target.author])]}:next;});setToast(direction==='like'?'Like saved.':'Recommendation preference saved.');};
  const dislikeReply=async(reply:Reply)=>{
    if(!needAccount())return;
    try{
      let count:number|undefined;
      if(isPublicServer()&&reply.serverBacked&&isLiked(reply.id)){
        const response=await fetch('/api/replies/'+reply.id+'/likes',{method:'DELETE',credentials:'same-origin'});
        const result=await response.json().catch(()=>({}));
        if(!response.ok)throw new Error(result.error||'Could not update feedback.');
        count=Number(result.count);
      }
      setData(current=>{const next=replyFeedback(current,reply.id,me!.id,'dislike');return count===undefined?next:{...next,replies:next.replies.map(item=>item.id===reply.id?{...item,serverLiked:false,serverLikeCount:count}:item)};});
    }catch(error){setToast(error instanceof Error?error.message:'Could not save feedback.');}
  };
  const share=async(p:Post|Reply)=>{
    const reply='post' in p;
    const url=new URL(routeHref({page:'post',value:reply?p.post:p.id,...(reply?{replyId:p.id}:{})}),window.location.origin).href;
    try{
      if(navigator.share)await navigator.share({title:'Rebur',text:reply?p.text:excerptOf(p),url});
      else {await navigator.clipboard.writeText(url);setToast(reply?'Reply link copied.':'Post link copied.');}
      if(!reply)setData(d=>recordEngagement(d,{post:p.id,viewer,context:'share',kind:'share',at:Date.now()}));
    }catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))setToast('Could not share the link. Please try again.');}
  };
  const save=(id:string)=>{if(!needAccount())return;setData(d=>({...d,saves:toggle(d.saves,me!.id,id)}));};
  const syncSocial=async()=>{if(local)return;const response=await fetch('/api/social',{credentials:'same-origin'});if(!response.ok)return;const payload=await response.json();setData(current=>{const follows:Record<string,string[]>={};for(const edge of payload.follows||[])(follows[edge.requester]||=[]).push(edge.recipient);const blocks:Record<string,string[]>={};for(const edge of payload.blocks||[])if(edge.blocker===current.current)(blocks[edge.blocker]||=[]).push(edge.blocked);const requests=(payload.requests||[]).map((request:{requester:string;recipient:string;created:number;person:Person})=>({requester:request.requester,recipient:request.recipient,created:request.created}));const people=new Map(current.people.map(person=>[person.id,person]));for(const request of payload.requests||[])people.set(request.person.id,{...people.get(request.person.id),...request.person,color:'sage'});return {...current,follows,blocks,followRequests:requests,people:[...people.values()]};});};
  useEffect(()=>{if(!isPublicServer()||!data.current)return;void syncSocial().catch(()=>undefined);},[data.current]);
  const refreshPublicPosts=async(postIds:string[]=[])=>{
    if(local)return;
    const paths=['/api/posts?limit=100',...[...new Set(postIds)].map(id=>`/api/posts?post=${encodeURIComponent(id)}`)];
    const responses=await Promise.all(paths.map(path=>fetch(path,{credentials:'same-origin'})));
    for(const response of responses)if(response.ok){const payload=await response.json();setData(current=>mergePublicContent(current,payload));}
  };
  const markNotificationsRead=async(ids?:string[])=>{if(isPublicServer()&&me){const response=await fetch('/api/notifications/read',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(ids?{ids}:{all:true})});const result=await response.json().catch(()=>({}));if(!response.ok){setToast(result.error||'Could not update notifications.');return;}}setData(current=>({...current,notices:current.notices.map(notice=>notice.user===me?.id&&(!ids||ids.includes(notice.id))?{...notice,read:true}:notice)}));};
  const follow=(id:string)=>{if(!needAccount())return;if(isPublicServer()&&/^[0-9a-f-]{36}$/i.test(id)){const following=(data.follows[me!.id]||[]).includes(id),requested=hasFollowRequest(me!.id,id);fetch(`/api/follows/${id}`,{method:following||requested?'DELETE':'POST',credentials:'same-origin'}).then(async response=>{const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not update follow.');await syncSocial();await refreshPublicPosts();setToast(result.requested?'Follow request sent.':following||requested?'Follow removed.':result.following?'Following account.':'');}).catch(error=>setToast(error.message||'Could not update follow.'));return;}setData(d=>{
    const already=(d.follows[me!.id]||[]).includes(id),requested=(d.followRequests||[]).some(request=>request.requester===me!.id&&request.recipient===id);
    const next=toggleFollow(d,me!.id,id);
    if(already||requested||next===d)return next;
    const recipient=person(id);
    const kind:NoticeKind=recipient&&getSettings(d,id).privateAccount?'followRequest':'follow';
    const text=kind==='followRequest'?`${me!.name} requested to follow you.`:`${me!.name} followed you.`;
    return {...next,notices:[...next.notices,...makeNotices(d,me!.id,`profile:${me!.id}`,kind,text,[id])]};
  });};
  const isFollowing=(id:string)=>!!me&&(data.follows[me.id]||[]).includes(id);
  const hasFollowRequest=(requester:string,recipient:string)=>(data.followRequests||[]).some(request=>request.requester===requester&&request.recipient===recipient);
  const isFollowRequested=(id:string)=>!!me&&hasFollowRequest(me.id,id);
  const followButton=(author:string)=>{
    const active=isFollowing(author),requested=isFollowRequested(author);
    const label=active?'Unfollow':requested?'Cancel follow request':'Follow';
    const Icon=active||requested?Check:Plus;
    return <button className="button secondary follow-result" aria-label={`${label} ${person(author)?.name||'author'}`} aria-pressed={active||requested} onClick={()=>follow(author)}><Icon size={13}/>{active?'Following':requested?'Requested':'Follow'}</button>;
  };
  const signOut=async()=>{
    if(signingOut.current)return;
    signingOut.current=true;
    try{
      if(!local){
        const response=await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin'});
        if(!response.ok)throw new Error('Sign-out failed.');
      }
      setData(current=>local?{...current,current:null}:emptyData());
      setTwoStepEnabled(false);
      setTermsAcceptanceRequired(false);
      setMenu(null);
      setNotificationsOpen(false);
      go('home');
      setToast('Signed out of Rebur.');
    }catch{
      setToast('Could not sign out. Try again.');
    }finally{signingOut.current=false;}
  };
  const startPost=()=>{if(!me){setComposeAfterAccount(true);setModal({kind:'account'});return;}setComposing(true);};
  const startBoost=(id:string)=>{if(local)setModal({kind:'boost',id});};
  const applyDraft=(next:DraftBlock[])=>{const normalized=normalizeDraft(next);setDraftBlocks(normalized);setPostBody(normalized.flatMap(block=>block.type==='text'&&block.text?[block.text]:[]).join('\n'));};
  const addDraftMedia=(files:File[])=>{
    if(!mediaUploadsEnabled)return;
    const media:DraftBlock[]=files.map(file=>({id:uid(),type:'media',file}));
    const caret=caretRef.current;
    const target=draftBlocks.findIndex(block=>block.id===caret?.id&&block.type==='text');
    const block=draftBlocks[target];
    if(!caret||target<0||block?.type!=='text'){applyDraft([...draftBlocks,...media]);return;}
    const position=Math.min(caret.pos,block.text.length);
    applyDraft([...draftBlocks.slice(0,target),{...block,text:block.text.slice(0,position)},...media,{id:uid(),type:'text',text:block.text.slice(position)},...draftBlocks.slice(target+1)]);
  };
  const moveDraftBlock=(index:number,direction:-1|1)=>{const target=index+direction;if(target<0||target>=draftBlocks.length)return;const next=[...draftBlocks];[next[index],next[target]]=[next[target],next[index]];applyDraft(next);};
  const addDraftText=(index:number)=>{const id=uid();setFocusBlock(id);applyDraft([...draftBlocks.slice(0,index),{id,type:'text',text:'',keep:true},...draftBlocks.slice(index)]);};
  const publish=async(e:FormEvent)=>{
    e.preventDefault();
    const hasContent=draftBlocks.some(block=>block.type==='media'||block.text.trim());
    if(publishing||!hasContent||!needAccount())return;
    if(!mediaUploadsEnabled&&draftBlocks.some(block=>block.type==='media')){setToast('Media uploads are paused. Remove attachments to publish text.');return;}
    if(draftBlocks.reduce((total,block)=>total+(block.type==='text'?block.text.length:0),0)>MAX_POST_CHARS){setToast(`Posts can be up to ${MAX_POST_CHARS.toLocaleString()} characters.`);return;}
    const draftText=draftBlocks.flatMap(block=>block.type==='text'?[block.text]:[]).join('\n');
    if(!mentionsAllowed(draftText))return;
    if(isPublicServer()){
      const id=uid();setPublishing(true);
      try{
        const uploaded=new Map<string,{id:string;name:string;kind:'image'|'video'}>();
        for(const block of draftBlocks){
          if(block.type!=='media')continue;
          const file=block.file,kind=file.type.startsWith('video/')?'video':'image',uploadId=await ensureDraftUpload(block);let state='uploaded';
          for(let attempt=0;!['held','published','failed','rejected'].includes(state)&&attempt<120;attempt++){await new Promise(resolve=>window.setTimeout(resolve,1500));const checked=await fetch('/api/media/uploads/'+uploadId,{credentials:'same-origin'});const status=await checked.json().catch(()=>({}));if(!checked.ok)throw new Error(status.error||'Could not check media processing.');state=status.state;}
          if(state==='failed'||state==='rejected')throw new Error('Media processing failed. The upload remains private.');if(!['held','published'].includes(state))throw new Error('Media processing is taking longer than expected. The upload remains private; try publishing again shortly.');uploaded.set(block.id,{id:uploadId,name:file.name,kind});
        }
        let position=0;const attachments=draftBlocks.flatMap(block=>block.type==='media'&&uploaded.has(block.id)?[{...uploaded.get(block.id)!,position:position++}]:[]);let blockMediaPosition=0;const contentBlocks:({type:'text';text:string}|{type:'media';position:number})[]=[];for(const block of draftBlocks){if(block.type==='text')contentBlocks.push({type:'text',text:block.text});else if(uploaded.has(block.id))contentBlocks.push({type:'media',position:blockMediaPosition++});}
        const response=await fetch('/api/posts',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({id,text:draftText,audience:getSettings(data,me!.id).postAudience,ai,attachments,contentBlocks})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not submit this post.');await clearPostDraft(me!.id);
        const orderedBlocks:PostBlock[]=contentBlocks.flatMap((block:any)=>block.type==='text'?[block]:attachments[block.position]?[{type:'media' as const,attachment:attachments[block.position]}]:[]);const post:Post={id,author:me!.id,text:draftText,topic:'',created:Date.now(),audience:getSettings(data,me!.id).postAudience,ai,serverBacked:true,attachments:attachments.map(({id,name,kind})=>({id,name,kind})),blocks:orderedBlocks};if(result.post?.status==='published'){setData(current=>({...current,posts:[post,...current.posts.filter(item=>item.id!==id)]}));go('post',id,me!.username);}setPostBody('');setDraftBlocks([{id:uid(),type:'text',text:''}]);caretRef.current=null;setComposing(false);setToast(result.message||'Post submitted for review.');
      }catch(error){setToast(error instanceof Error?error.message:'Could not submit this post.');}finally{setPublishing(false);setAi(false);}return;
    }
    setPublishing(true);
    const blocks:PostBlock[]=[];
    const savedMedia:string[]=[];
    try{
      for(const block of draftBlocks){
        if(block.type==='text'){const text=block.text.trim();if(text)blocks.push({type:'text',text});}
        else if(local){const attachment=await saveLocalMedia(block.file);savedMedia.push(attachment.id);blocks.push({type:'media',attachment});}
      }
    }catch(error){await Promise.allSettled(savedMedia.map(removeLocalMedia));setPublishing(false);setToast(error instanceof Error?error.message:'Could not save local media.');return;}
    await clearPostDraft(me!.id).catch(()=>undefined);
    const id=uid();const created=Date.now();
    const {text,attachments}=blocksSummary(blocks);
    setData(d=>{
      const post:Post={id,author:me!.id,text,topic:'',created,ai,audience:getSettings(d,me!.id).postAudience,...(attachments.length?{attachments,blocks}:{})};
      const followers=d.people.filter(person=>(d.follows[person.id]||[]).includes(me!.id)).map(person=>person.id);
      const mentioned=mentionsInText(d,text);
      const notices=[...makeNotices(d,me!.id,id,'post',`${me!.name} published a post.`,followers,created),...makeNotices(d,me!.id,id,'mention',`${me!.name} mentioned you in a post.`,mentioned,created)];
      return {...d,posts:[post,...d.posts],notices:[...d.notices,...notices]};
    });
    setPostBody('');setDraftBlocks([{id:uid(),type:'text',text:''}]);caretRef.current=null;setPublishing(false);setComposing(false);setAi(false);
    go('post',id,me!.username);setToast(local?'Your test post is saved on this browser.':'Your post is saved for this session.');
  };
  useEffect(()=>{if(!composing)return;const previousOverflow=document.body.style.overflow,previousOverscroll=document.body.style.overscrollBehavior;document.body.style.overflow='hidden';document.body.style.overscrollBehavior='none';return()=>{document.body.style.overflow=previousOverflow;document.body.style.overscrollBehavior=previousOverscroll;};},[composing]);
  useLayoutEffect(()=>{const element=replyRef.current;if(!element)return;element.style.height='auto';element.style.height=Math.min(120,element.scrollHeight)+'px';},[replyDraft,repliesOpen]);
  useEffect(()=>{if(repliesOpen&&replyParent)replyRef.current?.focus();},[repliesOpen,replyParent]);
  const sendReply=async(e:FormEvent)=>{
    e.preventDefault();
    const targetPost=visibleContentData.posts.find(item=>item.id===(repliesPostId||post?.id));
    if(!replyDraft.trim()||!targetPost||!needAccount())return;
    if(!canReplyToPost(data,targetPost,me!.id)){setToast('This post only accepts replies from people the author allows.');return;}
    if(!mentionsAllowed(replyDraft))return;
    const text=replyDraft.trim();
    const targetReply=conversationReplyTarget(visibleContentData.replies,targetPost.id,replyNav.depth?replyNav.stack[replyNav.depth-1]:undefined,replyParent);
    if(isPublicServer()&&targetPost.serverBacked){try{const response=await fetch('/api/replies',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({postId:targetPost.id,text,...(targetReply?{parentId:targetReply.id}:{})})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not submit reply.');if(result.status==='published'&&result.reply){const row=result.reply;setData(current=>({...current,replies:[...current.replies.filter(reply=>reply.id!==row.id),{id:row.id,post:row.post_id,author:row.account_id,text:row.body,parent:row.parent_id||undefined,created:new Date(row.created_at).getTime(),serverBacked:true}]}));}setReplyDraft('');setReplyParent(undefined);replyRef.current?.focus();setToast(result.message||'Reply submitted.');}catch(error){setToast(error instanceof Error?error.message:'Could not submit reply.');}return;}
    const root=targetReply?replyThreadRoot(visibleContentData.replies.filter(reply=>reply.post===targetPost.id),targetReply.id):undefined;
    const target=targetReply?.author||targetPost.author,created=Date.now();
    setData(d=>{
      const reply:Reply={id:uid(),post:targetPost.id,author:me!.id,text,created,...(targetReply?{parent:targetReply.id}:{})};
      const notices=[...makeNotices(d,me!.id,targetPost.id,'reply',`${me!.name} replied to your ${root?'reply':'post'}.`,[target],created),...makeNotices(d,me!.id,targetPost.id,'mention',`${me!.name} mentioned you in a reply.`,mentionsInText(d,text),created)];
      return {...d,replies:[...d.replies,reply],notices:[...d.notices,...notices]};
    });
    setReplyDraft('');setReplyParent(undefined);replyRef.current?.focus();setToast('Reply added.');
  };
  const replyThreads=(id:string)=>{
    const replies=visibleContentData.replies.filter(r=>r.post===id&&!blocked.includes(r.author));
    const threads=new Map<string,{root:Reply;replies:Reply[]}>();
    for(const reply of replies){
      const rootId=replyThreadRoot(replies,reply.id)||reply.id;
      const thread=threads.get(rootId)||{root:replies.find(r=>r.id===rootId)||reply,replies:[]};
      thread.replies.push(reply);
      threads.set(rootId,thread);
    }
    return [...threads.values()].map(thread=>({...thread,replies:thread.replies.filter(r=>r.id!==thread.root.id).sort((a,b)=>a.created-b.created)}));
  };
  const visibleReplies=(id:string)=>replyThreads(id).flatMap(thread=>[thread.root,...thread.replies]);
  const previewReplyCount=(id:string)=>directReplies(visibleContentData.replies,id).filter(reply=>!blocked.includes(reply.author)).length;
  const isLiked=(id:string)=>!!me&&((data.likes[id]||[]).includes(me.id)||!!data.posts.find(item=>item.id===id)?.serverLiked||!!data.replies.find(item=>item.id===id)?.serverLiked);
  const isSaved=(id:string)=>!!me&&(data.saves[me.id]||[]).includes(id);
  const repost=(id:string,type:'post'|'reply'='post')=>{
    if(!needAccount())return;
    const target=type==='reply'?data.replies.find(reply=>reply.id===id):data.posts.find(post=>post.id===id);
    if(!target)return;
    if(isPublicServer()&&target.serverBacked){
      if(target.serverRepostedByViewer&&target.serverRepostId){void (async()=>{try{const response=await fetch(`/api/posts/${target.serverRepostId}`,{method:'DELETE',credentials:'same-origin'});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not remove repost.');setData(d=>removePost(d,target.serverRepostId!));await refreshPublicPosts([type==='reply'?(target as Reply).post:id]);setToast('Repost removed.');}catch(error){setToast(error instanceof Error?error.message:'Could not remove repost.');}})();}
      else setModal({kind:'repost',id,type});
      return;
    }
    const undo=type==='reply'?data.posts.some(post=>post.author===me!.id&&post.quotedReply===id):(data.reposts||[]).some(r=>r.user===me!.id&&r.post===id);
    if(undo){setData(d=>type==='reply'?toggleReplyRepost(d,id):toggleRepost(d,id));setToast('Repost removed.');}
    else setModal({kind:'repost',id,type});
  };
  const repostButton=(p:Post|Reply,type:'post'|'reply'='post')=>{
    const localReposts=type==='reply'?data.posts.filter(post=>post.quotedReply===p.id&&!blocked.includes(post.author)):data.posts.filter(post=>post.quotedPost===p.id&&!blocked.includes(post.author));
    const active=!!me&&(p.serverBacked?!!p.serverRepostedByViewer:localReposts.some(post=>post.author===me.id));
    const count=p.serverBacked?(p.serverRepostCount||0):localReposts.length;
    return <button className={`${type==='reply'?'text-action reply-repost':'post-action'} ${active?'active':''}`} title={active?'Undo repost':'Repost'} aria-label={type==='reply'?(active?'Undo reply repost':'Repost reply'):(active?'Undo repost':'Repost')} aria-pressed={active} onClick={()=>repost(p.id,type)}><Repeat2 size={type==='reply'?15:17}/>{count>0&&<span className="action-count">{compactNumber(count)}</span>}<span className={type==='reply'?'':'action-label'}>{active?'Reposted':'Repost'}</span></button>;
  };
  const replyRepostButton=(reply:Reply)=>repostButton(reply,'reply');
  const searchBox=(home=false,closeOnSearch=false)=><form className={`search-box ${home?'large':''}`} onSubmit={e=>{search(e);if(closeOnSearch&&query.trim())setFeedSearchOpen(false);}}><Search size={home?21:19} strokeWidth={1.7}/><input autoFocus={closeOnSearch} aria-label="Search posts, replies, or profiles" placeholder="Search a question, idea, reply, or @username" value={query} onChange={e=>setQuery(e.target.value)} maxLength={200}/>{query&&<button type="button" className="icon-button clear-search" aria-label="Clear search" onClick={()=>setQuery('')}><X size={16}/></button>}{!home&&<button className="search-submit" aria-label="Search"><ArrowRight size={18}/></button>}</form>;
  const toggleProfileBlock=async(id:string)=>{
    if(!needAccount()||!me)return;
    const wasBlocked=blocked.includes(id);
    if(isPublicServer()){
      try {
        const response=await fetch(`/api/blocks/${id}`,{method:wasBlocked?'DELETE':'POST',credentials:'same-origin'});
        const result=await response.json().catch(()=>({}));
        if(!response.ok)throw new Error(result.error||'Could not update block.');
        await syncSocial();
      } catch (error) {
        setToast(error instanceof Error?error.message:'Could not update block.');
        return;
      }
    } else {
      setData(current=>({
        ...current,
        blocks:toggle(current.blocks,me.id,id),
        followRequests:(current.followRequests||[]).filter(({requester,recipient})=>
          !(requester===me.id&&recipient===id)&&!(requester===id&&recipient===me.id)
        )
      }));
    }
    setToast(wasBlocked?'Person unblocked.':'Person blocked.');
  };
  const postMenu=(id:string,author:string,type:'post'|'reply')=><details className="more-menu"><summary className="icon-button" aria-label={`${type==='post'?'Post':'Reply'} options`}><MoreHorizontal size={19}/></summary><div className="dropdown small-dropdown">{me?.id===author?<>{type==='post'&&<><button onClick={()=>setAnalyticsOpenId(id)}><BarChart3 size={15}/>Analytics</button><button onClick={()=>startBoost(id)}><TrendingUp size={15}/>Boost post</button></>}<button onClick={()=>setModal({kind:'edit',id,type})}><Pencil size={15}/>Edit {type}</button><button className="danger-text" onClick={()=>setModal({kind:'delete',id,type})}><Trash2 size={15}/>Delete {type}</button></>:<button onClick={()=>{if(needAccount())setModal({kind:'report',id,type});}}><Flag size={15}/>Report {type}</button>}</div></details>;
  const replyList=(id:string)=>{
    const threads=replyThreads(id);
    if(!threads.length)return <div className="reply-empty">No replies yet.</div>;
    const preview=threads[Math.abs([...id].reduce((sum,char)=>sum+char.charCodeAt(0),0))%threads.length].root;
    const previewPerson=person(preview.author);
    return <ConversationPreview variant="detail" person={previewPerson} entry={preview} replyCount={previewReplyCount(preview.id)} timeLabel={relative(preview.created)} onProfile={()=>go('profile',previewPerson?.username||'')} onOpen={()=>{openReplies(id);setReplyNav({stack:[preview.id],depth:1});}}>{preview.text}</ConversationPreview>;
  };
  const closeReplies=()=>{repliesSwitchRequest.current?.abort();setRepliesHistory([]);setRepliesOpen(false);setRepliesPostId(null);setReplyParent(undefined);resetReplyNav();};
  const openReplies=(id:string)=>{repliesSwitchRequest.current?.abort();if(!repliesOpen)setRepliesHistory([]);setRepliesPostId(id);setReplyParent(undefined);resetReplyNav();setRepliesOpen(true);};
  const openReply=(replyId:string)=>{repliesSwitchRequest.current?.abort();setReplyParent(undefined);setReplyNav(n=>({stack:[...n.stack.slice(0,n.depth),replyId],depth:n.depth+1}));};
  const openOriginalInReplies=async(id:string,replyId?:string)=>{
    repliesSwitchRequest.current?.abort();
    const controller=new AbortController();repliesSwitchRequest.current=controller;
    try{
      if(isPublicServer()){
        const response=await fetch('/api/posts?'+new URLSearchParams({post:id,limit:'1'}),{credentials:'same-origin',signal:controller.signal});
        const payload=await response.json().catch(()=>({}));
        if(!response.ok)throw new Error(payload.error||'Could not open the original conversation.');
        if(!payload.posts?.some((item:{id:string})=>item.id===id))throw new Error('Original post unavailable.');
        if(controller.signal.aborted)return;
        const merged=mergePublicContent(latestData.current,payload);
        const visible=filterMutedContent(merged,getSettings(merged).mutedWords);
        const blockedAuthors=merged.current?merged.blocks[merged.current]||[]:[];
        if(!visible.posts.some(post=>post.id===id&&!blockedAuthors.includes(post.author)))throw new Error('Original post unavailable.');
        if(replyId&&!visible.replies.some(reply=>reply.id===replyId&&reply.post===id&&!blockedAuthors.includes(reply.author)))throw new Error('Original reply unavailable.');
        setData(current=>mergePublicContent(current,payload));
      }else if(!visibleContentData.posts.some(post=>post.id===id&&!blocked.includes(post.author))){
        throw new Error('Original post unavailable.');
      }
      if(controller.signal.aborted)return;
      if(repliesPost&&(repliesPost.id!==id||replyId&&replyNav.stack[replyNav.depth-1]!==replyId))setRepliesHistory(history=>[...history,{postId:repliesPost.id,nav:{stack:[...replyNav.stack],depth:replyNav.depth},targetPostId:id,entryDepth:replyId?1:0}]);
      setRepliesPostId(id);setReplyParent(undefined);setReplyNav(replyId?{stack:[replyId],depth:1}:{stack:[],depth:0});
    }catch(error){if(!controller.signal.aborted)setToast(error instanceof Error?error.message:'Could not open the original conversation.');}
    finally{if(repliesSwitchRequest.current===controller)repliesSwitchRequest.current=null;}
  };
  const backConversation=()=>{
    repliesSwitchRequest.current?.abort();
    if(!repliesPost)return;
    const previous=previousReplyView(repliesPost.id,replyNav,repliesHistory);
    if(!previous)return;
    setRepliesHistory(previous.history);
    setRepliesPostId(previous.postId);setReplyParent(undefined);setReplyNav(previous.nav);
  };
  const repliesSheet=(p:Post)=>{
    const replies=visibleContentData.replies.filter(r=>r.post===p.id&&!blocked.includes(r.author));
    const canReply=!!me&&canReplyToPost(data,p,me.id);
    const roots=replyThreads(p.id).map(thread=>thread.root);
    const selectedId=replyNav.depth?replyNav.stack[replyNav.depth-1]:undefined;
    const targetReply=conversationReplyTarget(replies,p.id,selectedId,replyParent);
    const author=person(p.author),replyingTo=targetReply?person(targetReply.author):replyParent===null?person(p.author):undefined,attachments=attachmentsOf(p),hasVideo=attachments.some(item=>item.kind==='video');
    const view:ReplyViewProps={replies,person,postMenu,actions:replyActions,onOpen:openReply,onProfile:id=>go('profile',person(id)?.username||'')};
    const content=(docked:boolean)=>postGroups(p).map((group,index)=>group.type==='text'?<a className="post-body conversation-post-link" key={index} href={routeHref({page:'post',value:p.id})} onClick={event=>{if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();go('post',p.id);}}}>{group.text}</a>:!docked&&<MediaSet key={index} dataSaver={preferences.dataSaver} autoplay={preferences.autoplayVideos} attachments={group.attachments}/>);
    return <ConversationSheet onClose={closeReplies} onBack={replyNav.depth||repliesHistory.length?backConversation:undefined}
      media={hasVideo?<MediaSet attachments={attachments} dataSaver={preferences.dataSaver} autoplay={preferences.autoplayVideos}/>:undefined}
      footer={<form className="reply-composer notes-composer" onSubmit={sendReply}>
        {(targetReply||replyParent===null)&&<div className="replying-to"><span>Replying to @{replyingTo?.username||'unknown'}</span>{replyParent!==undefined&&<button type="button" className="icon-button" aria-label="Cancel reply to person" onClick={()=>setReplyParent(undefined)}><X size={14}/></button>}</div>}
        <div className="reply-input-row"><Avatar person={me} size="small"/><textarea ref={replyRef} aria-label="Your reply" placeholder={me&&!canReply?'Replies are limited for this post.':targetReply?'Reply to this comment…':'Post your reply…'} disabled={!!me&&!canReply} value={replyDraft} onChange={event=>setReplyDraft(event.target.value)} maxLength={3000} rows={1} required/><button className="button primary small-button conversation-send" aria-label={me?'Post reply':'Join to reply'} disabled={!replyDraft.trim()||!!me&&!canReply}><ArrowRight size={18}/></button></div>
      </form>}>
      {docked=><ReplyPanel key={p.id+':'+(selectedId||'post')} postId={p.id} parentId={selectedId} roots={roots} scrollPositions={replyScrollPositions.current} {...view}
        originalPost={<article className="conversation-original" onClick={event=>{const target=event.target as Element;if(target.closest('a,button,input,textarea,select,summary,.media-set'))return;go('post',p.id);}}><div className="conversation-original-header">{postIdentity(p)}{postMenu(p.id,p.author,'post')}</div>{content(docked)}{renderQuote(p,true)}{p.ai&&<span className="ai-label">Author disclosed AI-assisted content</span>}{postActions(p,true,true)}</article>}
        originalContext={<article className="conversation-original-context" onClick={event=>{const target=event.target as Element;if(target.closest('a,button,input,textarea,select,summary,.media-set'))return;go('post',p.id);}}><div className="conversation-context-avatar"><button className="reply-author-avatar" aria-label={'View '+(author?.name||'author')+' profile'} onClick={()=>go('profile',author?.username||'')}><Avatar person={author} size="small"/></button></div><div className="conversation-context-main"><div className="conversation-context-header"><button className="reply-author-profile" onClick={()=>go('profile',author?.username||'')}><PersonName person={author}/></button><a className="conversation-original-link" href={routeHref({page:'post',value:p.id})} onClick={event=>{if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();go('post',p.id);}}}>Original post<ArrowRight size={13}/></a></div>{content(docked)}{renderQuote(p,true)}{postActions(p,false,true)}</div></article>}/>}
    </ConversationSheet>;
  };
  const compactCount=(count:number)=>new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(count);
  const voteButtons=(p:Post)=><span className="post-votes" role="group" aria-label="Post feedback">{(['like','dislike'] as const).map(direction=>{const active=direction==='like'?isLiked(p.id):!!me&&(data.dislikes?.[p.id]||[]).includes(me.id);const Icon=direction==='like'?ThumbsUp:ThumbsDown;return <button key={direction} className={`vote-button ${active?'active':''}`} title={direction==='like'?'Show me more like this':'Show me less of this post'} aria-label={direction==='like'?'Show me more like this':'Show me less of this post'} aria-pressed={!!active} onClick={()=>vote(p.id,direction)}><Icon size={17} fill={active?'currentColor':'none'}/>{direction==='like'&&<span className="action-count">{compactCount(p.serverBacked?(p.serverLikeCount||0):(data.likes[p.id]||[]).length)}</span>}</button>;})}</span>;
  const shareButton=(p:Post)=><button className="post-action" title="Share post" aria-label="Share post" onClick={()=>void share(p)}><Share2 size={17}/><span className="action-label">Share</span></button>;
  const postStats=(p:Post,detail=false)=>{
    const ownPost=p.author===me?.id;
    const showAi=p.ai&&!detail;
    if(!ownPost&&!showAi)return null;
    return <div className="post-stats">
      {ownPost&&<button className="creator-post-tool" aria-label="View post analytics" onClick={()=>setAnalyticsOpenId(p.id)}><BarChart3 size={14}/>Analytics</button>}
      {showAi&&<span className="ai-label">AI-assisted</span>}
      {ownPost&&local&&<button className="creator-post-tool creator-boost-tool" aria-label="Boost post" onClick={()=>startBoost(p.id)}><TrendingUp size={14}/>Boost</button>}
    </div>;
  };
  const saveButton=(p:Post|Reply)=>{
    const kind='post' in p?'reply':'post',saved=isSaved(p.id);
    return <button className={'post-action post-save '+(saved?'active':'')} title={(saved?'Unsave ':'Save ')+kind} aria-label={(saved?'Unsave ':'Save ')+kind} aria-pressed={saved} onClick={()=>save(p.id)}><Bookmark size={17} fill={saved?'currentColor':'none'}/><span className="action-label">{saved?'Saved':'Save'}</span></button>;
  };
  const replyActions=(reply:Reply)=>{
    const likes=reply.serverBacked?(reply.serverLikeCount||0):(data.likes[reply.id]||[]).length;
    const disliked=!!me&&(data.dislikes?.[reply.id]||[]).includes(me.id);
    return <div className="reply-actions" role="group" aria-label="Comment actions">
      <button type="button" className="text-action" title="Reply" aria-label="Reply to comment" onClick={()=>{if(!repliesOpen||repliesPost?.id!==reply.post)openReplies(reply.post);setReplyParent(reply.id);replyRef.current?.focus();}}><MessageCircle size={16}/><span>{compactNumber(replyDescendantCount(visibleContentData.replies,reply.id))}</span></button>
      <button type="button" className={'text-action '+(isLiked(reply.id)?'active':'')} title="Like reply" aria-label="Like reply" aria-pressed={isLiked(reply.id)} onClick={()=>like(reply.id)}><ThumbsUp size={16} fill={isLiked(reply.id)?'currentColor':'none'}/><span>{compactNumber(likes)}</span></button>
      <button type="button" className={'text-action '+(disliked?'active':'')} title="Dislike reply" aria-label="Dislike reply" aria-pressed={disliked} onClick={()=>void dislikeReply(reply)}><ThumbsDown size={16} fill={disliked?'currentColor':'none'}/></button>
      {replyRepostButton(reply)}{saveButton(reply)}
      <button type="button" className="text-action" title="Share reply" aria-label="Share reply" onClick={()=>void share(reply)}><Share2 size={16}/></button>
    </div>;
  };
  const postActions=(p:Post,detail=false,inReplies=false)=><div className={`post-footer ${detail?'detail-footer':''}`}>{postStats(p,detail)}<div className="post-action-row" role="group" aria-label="Post actions">{<button className="post-action" title="Reply" aria-label={`${visibleReplies(p.id).length} ${visibleReplies(p.id).length===1?'reply':'replies'}`} onClick={()=>{if(inReplies){setReplyParent(null);replyRef.current?.focus();}else openReplies(p.id);}}><MessageCircle size={17}/><span className="action-count">{compactCount(visibleReplies(p.id).length)}</span><span className="action-label">{visibleReplies(p.id).length===1?'reply':'replies'}</span></button>}{voteButtons(p)}{repostButton(p)}{saveButton(p)}{shareButton(p)}</div></div>;
  const postIdentity=(post:Post)=>{
    const author=person(post.author);
    return <div className="repost-identity">
      <button className="repost-profile" onClick={()=>go('profile',author?.username||'')} aria-label={`View ${author?.name||'author'} profile`}>
        <Avatar person={author}/>
        <PersonName person={author}/>
      </button>
      <PostBylineMeta entry={post} timeLabel={relative(post.created)}/>
    </div>;
  };
  const previewText=(text:string,maxLines=PREVIEW_LINES)=>route.page==='search'?<SearchPreview text={text} query={route.value} maxLines={maxLines}/>:<PreviewText text={text} maxLines={maxLines}/>;
  const renderQuote=(p:Post,inReplies=false)=>{
    if(p.quotedReply){
      const reply=p.quotedReplyData||visibleContentData.replies.find(reply=>reply.id===p.quotedReply);
      if(!reply||blocked.includes(reply.author))return <div className="context-preview quote-context unavailable-quote">Original reply unavailable.</div>;
      const author=person(reply.author);
      return <ConversationPreview person={author} entry={reply} timeLabel={relative(reply.created)} variant="quote" label="Reposted reply"
        onProfile={()=>go('profile',author?.username||'')} onOpen={()=>{
          if(inReplies){void openOriginalInReplies(reply.post,reply.id);return;}
          const sourceLoaded=visibleContentData.posts.some(post=>post.id===reply.post);
          if(route.page==='post'||!sourceLoaded){
            go('post',reply.post,undefined,true,reply.id);
            return;
          }
          openReplies(reply.post);
          setReplyNav({stack:[reply.id],depth:1});
        }}>
        {previewText(reply.text,3)}
      </ConversationPreview>;
    }
    if(!p.quotedPost)return null;
    const original=visibleContentData.posts.find(candidate=>candidate.id===p.quotedPost);
    if(!original||blocked.includes(original.author))return <div className="context-preview quote-context unavailable-quote">Original post unavailable.</div>;
    const author=person(original.author),attachments=attachmentsOf(original);
    return <ConversationPreview person={author} entry={original} timeLabel={relative(original.created)} kind="post" variant="quote" label="Reposted"
      href={routeHref({page:'post',value:original.id})} onOpen={()=>{if(inReplies)void openOriginalInReplies(original.id);else go('post',original.id);}} onProfile={()=>go('profile',author?.username||'')}
      media={<>{attachments.length>0&&<MediaSet dataSaver={preferences.dataSaver} autoplay={preferences.autoplayVideos} attachments={attachments} preview/>}
        {original.ai&&<span className="ai-label">AI-assisted</span>}</>}>
      {original.text&&previewText(original.text,3)}
    </ConversationPreview>;
  };
  const capturePlacement=(p:Post,boost?:Boost,position?:number)=>{
    if(!listContext)return;
    const entry={post:p.id,context:boost?boostContext(boost,listContext):listContext,position:position??rankedPosts.findIndex(item=>item.id===p.id)};
    clickedPlacement.current=entry;setTimeout(()=>{if(clickedPlacement.current===entry)clickedPlacement.current=null;},0);
  };
  const renderPostCard=(p:Post,{boost,position,surface='feed',reply}:{boost?:Boost;position?:number;surface?:'feed'|'search';reply?:Reply}={})=>{
    const match=reply??(surface==='search'?matchingReply(searchData,p,route.value,searchIndex):undefined);
    const byline=<>{postIdentity(p)}{p.author!==me?.id&&followButton(p.author)}</>;
    const body=<PostPreviewBody groups={postGroups(p)} href={routeHref({page:'post',value:p.id})} onOpen={()=>go('post',p.id)}
      transform={previewText} dataSaver={preferences.dataSaver} autoplay={preferences.autoplayVideos}
      repost={!!(p.quotedPost||p.quotedReply)} searchQuery={surface==='search'?route.value:undefined}/>;
    const matchPreview=match&&<ConversationPreview person={person(match.author)} entry={match} replyCount={previewReplyCount(match.id)}
      timeLabel={relative(match.created)} variant="search"
      onProfile={()=>go('profile',person(match.author)?.username||'')}
      onOpen={()=>{openReplies(p.id);setReplyNav({stack:[match.id],depth:1});}}>
      <SearchPreview text={match.text} query={route.value} maxLines={3}/>
    </ConversationPreview>;
    return <article className={`result post-thread ${(p.quotedPost||p.quotedReply)?'comment-repost':''} ${boost?'sponsored-result':''}`} key={reply?`reply:${reply.id}`:boost?`boost:${boost.id}`:p.id} onKeyDownCapture={()=>capturePlacement(p,boost,position)} onClickCapture={e=>{capturePlacement(p,boost,position);const anchor=(e.target as Element).closest('a');if(anchor&&anchor.getAttribute('href')===routeHref({page:'post',value:p.id}))noteClick(p.id);}} onClick={e=>{const target=e.target as Element;if(target.closest('button,a,input,textarea,select,.context-preview'))return;go('post',p.id);}} data-post-id={listContext?p.id:undefined} data-context={listContext?(boost?boostContext(boost,listContext):listContext):undefined} data-position={listContext?(position??rankedPosts.findIndex(item=>item.id===p.id)):undefined} aria-label={(p.quotedPost||p.quotedReply)?`Open repost by ${person(p.author)?.name||'author'}`:`Open post by ${person(p.author)?.name||'author'}`}>
      {boost&&<span className="sponsored-label">Sponsored <span>· Local preview</span></span>}
      <div className={`post-thread-chain ${match?'has-match':''}`}>
        <div className="result-meta post-thread-header">{byline}</div>
        <div className="post-thread-content">{body}{renderQuote(p)}</div>
        {matchPreview&&<div className="post-thread-match">{matchPreview}</div>}
      </div>
      {postActions(p)}
    </article>;
  };
  const postCard=(p:Post)=>renderPostCard(p);
  const feedCard=(entry:ReturnType<typeof feedEntries>[number])=>postCard(entry.post);
  const renderRanked=(posts:Post[],surface:'feed'|'search')=>local
    ?sponsoredEntries(visibleContentData,posts,surface,route.value,boostClock).map((entry,position)=>renderPostCard(entry.post,{boost:entry.boost,position,surface}))
    :posts.map((post,position)=>renderPostCard(post,{position,surface}));
  const empty=(title:string,body:string,icon:ReactNode=<Search size={25}/>)=><div className="empty-state"><span className="empty-icon">{icon}</span><h2>{title}</h2><p>{body}</p></div>;
  const discoveryControls=<div className="discovery-controls">{discovery.loading&&<p role="status">{route.page==='search'?'Searching conversations…':'Loading posts…'}</p>}{discovery.error&&<div role="alert"><p>{discovery.error}</p><button className="button secondary small-button" onClick={discovery.retry}>Try again</button></div>}{discovery.hasMore&&!discovery.error&&<button className="button secondary" disabled={discovery.loading} onClick={discovery.loadMore}>Load more {route.page==='search'?'results':'posts'}</button>}</div>;
  const repostTarget=modal?.kind==='repost'?(modal.type==='reply'?data.replies.find(reply=>reply.id===modal.id):data.posts.find(post=>post.id===modal.id)):undefined;
  const draftTextLength=draftBlocks.reduce((total,block)=>total+(block.type==='text'?block.text.length:0),0);
  const composerContent=<>
    <div className="composer-blocks">{draftBlocks.map((block,index)=>block.type==='text'
      ?<div className="composer-text-block" key={block.id}><AutoTextarea value={block.text} label={draftBlocks.length>1?`Post text ${index+1}`:'Post text'} placeholder={draftBlocks.length>1?'Add more text…':'Write a post…'} autoFocus={focusBlock===block.id||(index===0&&draftBlocks.length===1)} rows={index===0&&draftBlocks.length===1?6:1} maxLength={Math.max(block.text.length,MAX_POST_CHARS-(draftTextLength-block.text.length))} onCaret={pos=>{caretRef.current={id:block.id,pos};}} onChange={text=>applyDraft(draftBlocks.map(item=>item.id===block.id?{...item,text}:item))}/>{block.keep&&!block.text&&index!==draftBlocks.length-1&&<button type="button" className="icon-button composer-remove-text" aria-label="Remove text box" onClick={()=>applyDraft(draftBlocks.filter(item=>item.id!==block.id))}><X size={14}/></button>}</div>
      :<Fragment key={block.id}>{(index===0||draftBlocks[index-1].type==='media')&&<button type="button" className="composer-add-text" onClick={()=>addDraftText(index)}>Add text</button>}<div className="composer-media-row"><span className="composer-media-thumb"><PostMedia dataSaver={preferences.dataSaver} file={block.file} preview/></span><span className="composer-media-name"><PreviewText text={block.file.name} maxLines={1}/></span><span className="composer-media-controls"><button type="button" className="icon-button" aria-label={`Move ${block.file.name} up`} disabled={publishing||index===0} onClick={()=>moveDraftBlock(index,-1)}><ChevronUp size={16}/></button><button type="button" className="icon-button" aria-label={`Move ${block.file.name} down`} disabled={publishing||!draftBlocks.slice(index+1).some(item=>item.type==='media'||item.text.trim())} onClick={()=>moveDraftBlock(index,1)}><ChevronDown size={16}/></button><button type="button" className="icon-button" aria-label={`Remove ${block.file.name}`} disabled={publishing} onClick={()=>applyDraft(draftBlocks.filter(item=>item.id!==block.id))}><X size={15}/></button></span></div></Fragment>)}</div>
    <div className="composer-toolbar"><div className="composer-options">{mediaUploadsEnabled&&<><input ref={mediaInput} type="file" accept="image/*,video/*" multiple hidden onChange={e=>{const selected=Array.from(e.target.files||[]);e.target.value='';if(!selected.length)return;const supported=selected.filter(isSupportedMediaFile);const accepted=supported.filter(file=>file.size<=100*1024*1024);const messages:string[]=[];if(supported.length!==selected.length)messages.push('Choose image or video files.');if(accepted.length!==supported.length)messages.push('Each file must be under 100 MB.');const room=MAX_POST_MEDIA-draftBlocks.filter(block=>block.type==='media').length;if(accepted.length>room)messages.push('A post can include up to eight photos or videos.');if(messages.length)setToast(messages.join(' '));const take=accepted.slice(0,Math.max(0,room));if(take.length)addDraftMedia(take);}}/><button type="button" className="button secondary small-button" disabled={publishing||draftBlocks.filter(block=>block.type==='media').length>=MAX_POST_MEDIA} onClick={()=>mediaInput.current?.click()}><ImagePlus size={17}/>{draftBlocks.some(block=>block.type==='media')?`Add media (${draftBlocks.filter(block=>block.type==='media').length}/${MAX_POST_MEDIA})`:'Add photos/videos'}</button></>}<label className="checkbox-label"><input type="checkbox" checked={ai} onChange={e=>setAi(e.target.checked)}/>AI-assisted content</label></div>
    <div className="composer-bottom"><small aria-live="polite">{draftTextLength.toLocaleString()} / {MAX_POST_CHARS.toLocaleString()} characters</small><button className="button primary" disabled={publishing||draftTextLength>MAX_POST_CHARS||!draftBlocks.some(block=>block.type==='media'||block.text.trim())}>{publishing?'Saving…':'Publish post'}<ArrowRight size={15}/></button></div></div>
  </>;
  const composer=<form className="composer notes-composer create-post-composer" onSubmit={publish}>
    <div className="result-meta"><div className="repost-identity"><span className="repost-profile"><Avatar person={me}/><PersonName person={me}/></span></div></div>{composerContent}
  </form>;
  if(!local&&window.location.hostname==='admin.rebur.co')return <AdminDashboard/>;
  if(route.page==='admin')return <AdminRedirect/>;
  const browsePage=['home','for-you','following','search'].includes(route.page);
  const pageTitle=route.page==='settings'?settingsPageTitle(route.value):route.page==='profile'?'Profile':route.page==='post'?'Post':route.page==='saved'?'Saved':route.page==='analytics'?'Post analytics':'Page not found';
  return <div className={`app ${browsePage?'browse-app':'focus-app'} ${route.page==='home'?'home-app':''} ${route.page==='for-you'||route.page==='following'?'feed-app':''} ${route.page==='settings'?'settings-app':''}`}>
    {browsePage&&<><header className="header"><a className="wordmark" href={routeHref({page:defaultTab(data),value:''})} aria-label="Rebur home" onClick={e=>{if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();go(defaultTab(data));}}}><img className="brand-logo" src="/logo.svg" alt="" width={32} height={32}/><span className="brand-name">Rebur</span></a>{route.page!=='home'&&route.page!=='for-you'&&route.page!=='following'&&route.page!=='settings'&&<div className="header-search">{searchBox()}</div>}<div className="header-actions" ref={menuRef}>
      {(route.page==='for-you'||route.page==='following')&&<button className={`icon-button ${feedSearchOpen?'selected':''}`} aria-label={feedSearchOpen?'Close search':'Search'} aria-expanded={feedSearchOpen} aria-controls="feed-search" onClick={()=>setFeedSearchOpen(open=>!open)}>{feedSearchOpen?<X size={20}/>:<Search size={20} strokeWidth={1.6}/>}</button>}
      {me&&<div className="menu-anchor"><button className="icon-button header-create-button" aria-label="Create post" title="Create post" onClick={startPost}><Plus size={19}/></button></div>}
      <div className="menu-anchor">{me?<button className="account-button" aria-label="Account menu" aria-expanded={menu==='account'} onClick={()=>{setMenu(menu==='account'?null:'account');setNotificationsOpen(false);}}><Avatar person={me} size="small"/><ChevronDown size={13}/></button>:<button className="button join-button" onClick={()=>setModal({kind:'account'})}>Join Rebur<ArrowRight size={15}/></button>}{menu==='account'&&me&&<div className="dropdown account-panel"><div className="account-info"><PersonName person={me}/></div><button onClick={()=>go('profile',me.username)}><UserRound size={17}/>Your profile</button><button onClick={()=>go('saved')}><Bookmark size={17}/>Saved</button><button onClick={()=>{setMenu(null);go('settings');}}><Settings size={17}/>Settings</button><div className="menu-divider"/><section className="account-notifications" aria-label="Notifications"><button className="account-notifications-trigger" aria-expanded={notificationsOpen} onClick={()=>setNotificationsOpen(open=>!open)}><span><Bell size={16}/>Notifications{unread>0&&<strong className="unread-notice-count">{unread} new</strong>}</span><ChevronDown size={15}/></button>{notificationsOpen&&<div className="account-notification-panel"><div className="panel-title"><strong>Notifications</strong>{unread>0&&<button className="link" onClick={()=>void markNotificationsRead()}>Mark all read</button>}</div>{notices.length?notices.slice().reverse().map(n=><button key={n.id} className={`notice ${n.read?'':'unread'}`} onClick={()=>{void markNotificationsRead([n.id]);if(n.post.startsWith('profile:')){const target=person(n.post.slice(8));if(target)go('profile',target.username);}else go('post',n.post);}}><Avatar person={person(n.actor)} size="small"/><span className="notice-content"><PersonName person={person(n.actor)}/><span>{n.text}</span><small>{relative(n.created)}</small></span></button>):<div className="panel-empty"><Bell size={25}/><strong>No notifications yet</strong><p>Updates about replies and followed accounts will appear here.</p></div>}</div>}</section><div className="menu-divider"/><button onClick={()=>{setMenu(null);setModal({kind:'account'});}}><Users size={17}/>Switch account</button><button onClick={()=>void signOut()}><LogOut size={17}/>Sign out</button></div>}</div>
    </div>{(route.page==='for-you'||route.page==='following')&&feedSearchOpen&&<div id="feed-search" className="feed-search-form" onKeyDown={e=>{if(e.key==='Escape'){setFeedSearchOpen(false);document.querySelector<HTMLButtonElement>('[aria-controls="feed-search"]')?.focus();}}}>{searchBox(false,true)}</div>}</header>
    {me&&<nav className="primary-tabs" aria-label="Main navigation"><div className="primary-tabs-inner"><button className={route.page==='for-you'||route.page==='following'?'active':''} aria-current={route.page==='for-you'||route.page==='following'?'page':undefined} onClick={()=>go(preferences.followingFeed?'following':'for-you')}>For You</button><button className={route.page==='home'||route.page==='search'?'active':''} aria-current={route.page==='home'||route.page==='search'?'page':undefined} onClick={()=>go('home')}>Search</button></div></nav>}</>}
    {!browsePage&&<PageBar title={pageTitle} onBack={back} backLabel={route.page==='settings'&&route.value?'Back to Settings':'Go back'} actions={route.page==='post'?<button type="button" onClick={surprise} aria-label="Surprise me" title="Surprise me"><Shuffle size={18}/><span className="page-action-label">Surprise me</span></button>:undefined}/>}
    {storageError&&route.page!=='settings'&&<div className="storage-warning" role="alert">{storageError}</div>}
    {robots&&<meta name="robots" content={robots}/>}
    <main id="main-content" className={route.page==='settings'?'settings-main':route.page==='post'?'post-main-content':''}>
      {route.page==='post'&&post&&!blocked.includes(post.author)&&<div className="post-main-menu">{postMenu(post.id,post.author,'post')}</div>}
      {route.page==='home'&&<section className="home-content"><div className="home-search">{searchBox(true)}<div className="search-actions"><button className="button primary" onClick={()=>search()} disabled={!query.trim()}>Search<ArrowRight size={17}/></button><button className="button secondary" onClick={surprise}><Shuffle size={17}/>Surprise me</button></div></div></section>}
      {(route.page==='for-you'||route.page==='following')&&<div className="content-shell results-layout feed-layout"><section className="results-main"><div className="feed-view-controls" role="group" aria-label="Feed view"><button aria-pressed={route.page==='for-you'} onClick={()=>{setData(d=>updateSettings(d,{followingFeed:false}));go('for-you');}}>Recommended</button><button aria-pressed={route.page==='following'} onClick={()=>{setData(d=>updateSettings(d,{followingFeed:true}));go('following');}}>Following</button></div>{rankedPosts.length?(route.page==='following'?followingPosts.map(feedCard):renderRanked(rankedPosts,'feed')):!discovery.loading&&!discovery.error&&empty(route.page==='following'?'Your Following feed starts with a follow':'No posts yet',route.page==='following'?'Follow people from their profiles to see their latest posts here.':'New posts will show up here.')}{discoveryControls}</section></div>}

      {route.page==='search'&&<div className="content-shell results-layout search-layout"><section className="results-main"><div className="results-heading search-results-heading"><h1 className="sr-only">Search results</h1><p className="search-result-count">{discovery.loading&&!resultCount?'Searching…':`${resultCount.toLocaleString()} ${resultCount===1?'result':'results'}${discovery.hasMore?' loaded':''}`}</p></div>{route.value.startsWith('@')?<div className="profile-results">{data.people.filter(p=>p.username.includes(route.value.slice(1).toLowerCase())&&!blocked.includes(p.id)).map(p=><button className="person-result" key={p.id} onClick={()=>go('profile',p.username)}><Avatar person={p}/><span className="person-summary"><PersonName person={p}/>{p.bio&&<small>{p.bio}</small>}</span><ChevronRight size={18}/></button>)}{!data.people.some(p=>p.username.includes(route.value.slice(1).toLowerCase())&&!blocked.includes(p.id))&&empty('No profiles found','Try a different username.')}</div>:results.length?renderRanked(results,'search'):!discovery.loading&&!discovery.error&&empty('No conversations found',`No posts or replies match “${route.value}” yet. Try another search.`,<Search size={26}/>) }{!route.value.startsWith('@')&&discoveryControls}</section></div>}
      {route.page==='post'&&(post&&!blocked.includes(post.author)?<div className="discussion-shell"><article className="discussion"><div className="discussion-meta">{postIdentity(post)}<div className="discussion-controls">{post.author!==me?.id&&followButton(post.author)}</div></div><h1 className="sr-only">Post</h1>{postGroups(post).map((group,index)=>group.type==='text'?<div className="post-body" key={index}>{group.text}</div>:<MediaSet key={index} dataSaver={preferences.dataSaver} autoplay={preferences.autoplayVideos} attachments={group.attachments}/>)} {renderQuote(post)}{post.ai&&<span className="ai-label">Author disclosed AI-assisted content</span>}{postActions(post,true)}</article><section className="replies-section"><button type="button" className="replies-bar" aria-haspopup="dialog" onClick={()=>setRepliesOpen(true)}><h2>Replies <span className="reply-count">{compactCount(visibleReplies(post.id).length)}</span></h2></button>{replyList(post.id)}</section></div>:<div className="narrow-content">{empty('Post unavailable','This post may have been deleted, muted, or its author is blocked.')}</div>)}
      {route.page==='profile'&&(profile?<div className="profile-shell profile-page"><div className="profile-top"><div className="profile-identity">
        <div className="profile-name-line"><Avatar person={profile} size="large"/><h1>{profile.name}</h1><span className="profile-username">@{profile.username}</span></div>
        <div className="profile-counts">
          <button type="button" onClick={()=>setConnectionList('followers')}>Followers <strong>{profile.followers??Object.values(data.follows).filter(ids=>ids.includes(profile.id)).length}</strong></button>
          <button type="button" onClick={()=>setConnectionList('following')}>Following <strong>{profile.followingCount??(data.follows[profile.id]||[]).length}</strong></button>
        </div>
      </div>
      <div className="profile-buttons">
        {profile.id===me?.id
          ?<button className="icon-button profile-options-trigger" aria-label="Profile options" onClick={()=>setModal({kind:'editProfile'})}><MoreHorizontal size={18}/></button>
          :<details className="more-menu profile-options" onBlur={event=>{
            if(!event.currentTarget.contains(event.relatedTarget))event.currentTarget.open=false;
          }} onKeyDown={event=>{
            if(event.key==='Escape'&&event.currentTarget.open){
              event.currentTarget.open=false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}>
            <summary className="icon-button profile-options-trigger" aria-label="Profile options"><MoreHorizontal size={18}/></summary>
            <div className="dropdown small-dropdown">
              <button type="button" onClick={event=>{
                const menu=event.currentTarget.closest('details');
                if(menu){menu.open=false;menu.querySelector('summary')?.focus();}
                if(needAccount())setModal({kind:'report',id:profile.id,type:'profile'});
              }}><Flag size={15}/>Report profile</button>
              <button type="button" onClick={event=>{
                const menu=event.currentTarget.closest('details');
                if(menu){menu.open=false;menu.querySelector('summary')?.focus();}
                void toggleProfileBlock(profile.id);
              }}><Shield size={15}/>{blocked.includes(profile.id)?'Unblock person':'Block person'}</button>
            </div>
          </details>}
        {profile.id!==me?.id&&<div className="profile-side-follow">{followButton(profile.id)}</div>}
      </div>
      </div>{profile.bio&&<p className="profile-bio">{profile.bio}</p>}{blocked.includes(profile.id)?empty('You’ve blocked this person','Unblock them from Profile options to see their contributions.'):<><ProfileContributions data={visibleContentData} profile={profile} postIds={discovery.ids} loading={discovery.loading} postCard={postCard} replyCard={(post,reply)=>renderPostCard(post,{reply})} empty={empty}/>{discoveryControls}</>}</div>:<div className="narrow-content">{empty('Profile not found','Try searching for another username.')}</div>)}
      {route.page==='saved'&&<div className="profile-shell"><h1 className="sr-only">Saved</h1><p className="page-subtitle">Posts and replies you saved.</p>{me?savedContributions(visibleContentData,me.id).length?savedContributions(visibleContentData,me.id).map(item=>item.kind==='post'?postCard(item.post):<div className="saved-reply-card" key={'saved:'+item.reply.id}><span className="saved-reply-label">Saved reply</span><ConversationPreview person={person(item.reply.author)} entry={item.reply} timeLabel={relative(item.reply.created)} variant="search" href={routeHref({page:'post',value:item.post.id,replyId:item.reply.id})} onProfile={()=>go('profile',person(item.reply.author)?.username||'')} onOpen={()=>{openReplies(item.post.id);setReplyNav({stack:[item.reply.id],depth:1});}} media={replyActions(item.reply)}><PreviewText text={item.reply.text} maxLines={3}/></ConversationPreview></div>):!discovery.loading&&!discovery.error&&empty('Nothing saved yet','Save a post or reply to find it here.',<Bookmark size={26}/>):<>{empty('Save for later','Create an account to save posts and replies across devices.')}<button className="button primary centered" onClick={()=>setModal({kind:'account'})}>Create account</button></>}{me&&discoveryControls}</div>}
      {route.page==='settings'&&<SettingsPage data={data} section={route.value} onSupportTicket={ticket=>setData(current=>({...current,supportTickets:[ticket,...(current.supportTickets||[]).filter(item=>item.id!==ticket.id)]}))} storageError={storageError} onSection={openSettingsSection} onUpdate={patch=>{const next=updateSettings(data,patch);if(isPublicServer()&&me&&Object.keys(patch).some(key=>['privateAccount','allowCrawling','allowReplies','allowMentions','postAudience'].includes(key))){fetch('/api/profile',{method:'PATCH',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({name:me.name,bio:me.bio,...Object.fromEntries(Object.entries(patch).filter(([key])=>['privateAccount','allowCrawling','allowReplies','allowMentions','postAudience'].includes(key)))})}).then(async response=>{const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not save account settings.');setData(current=>updateSettings(current,patch));}).catch(error=>setToast(error.message||'Could not save account settings.'));}else setData(next);}} onHomepage={setHomepage} onEdit={()=>setModal({kind:'editProfile'})} onJoin={()=>setModal({kind:'account'})} onSwitchProfile={()=>setModal({kind:'account'})} onSignOut={()=>void signOut()} onUnblock={id=>{if(!me)return;if(isPublicServer()){fetch(`/api/blocks/${id}`,{method:'DELETE',credentials:'same-origin'}).then(()=>syncSocial()).catch(()=>setToast('Could not unblock account.'));}else setData(d=>({...d,blocks:toggle(d.blocks,me.id,id)}));}} onResolveFollow={(requester,approve)=>{if(!me)return;if(isPublicServer()){fetch(`/api/follow-requests/${requester}`,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({action:approve?'approve':'decline'})}).then(async response=>{const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not update request.');await syncSocial();await refreshPublicPosts();setToast(approve?'Follow request approved.':'Follow request declined.');}).catch(error=>setToast(error.message||'Could not update request.'));}else setData(d=>resolveFollowRequest(d,me.id,requester,approve));}} onExport={exportAccount} onMarkRead={()=>void markNotificationsRead()} onResetFeedActivity={()=>{const reset=()=>{setData(d=>clearFeedActivity(d));setToast('Activity-based recommendations have been reset.');};if(isPublicServer())fetch('/api/account/activity',{method:'DELETE',credentials:'same-origin'}).then(async response=>{const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not reset feed activity.');reset();}).catch(error=>setToast(error.message||'Could not reset feed activity.'));else reset();}} onInfo={kind=>setModal({kind})} twoStepEnabled={twoStepEnabled} onSetTwoStep={requestTwoStepChange}/>}
      {!['home','search','for-you','following','post','profile','saved','settings','analytics'].includes(route.page)&&<div className="narrow-content">{empty('Page not found','This page doesn’t exist.')}</div>}
      {route.page==='analytics'&&<div className="narrow-content"><h1 className="sr-only">Post analytics</h1><AnalyticsPage data={data} id={route.value} local={local} onBack={back} onBoost={startBoost} onToggle={id=>setData(d=>toggleBoost(d,id))}/></div>}
    </main>
    {repliesOpen&&repliesPost&&repliesSheet(repliesPost)}
    {connectionList&&route.page==='profile'&&profile&&<Dialog title={connectionList==='followers'?'Followers':'Following'} close={()=>setConnectionList(null)}>
      <ProfileConnections key={profile.id+connectionList} data={data} profile={profile} list={connectionList} onOpen={username=>{setConnectionList(null);go('profile',username);}} onFollow={follow}/>
    </Dialog>}
    {analyticsOpenId&&<Dialog title="Post analytics" close={()=>setAnalyticsOpenId(null)}><AnalyticsPage data={data} id={analyticsOpenId} local={local} onBack={()=>setAnalyticsOpenId(null)} onBoost={id=>{setAnalyticsOpenId(null);startBoost(id);}} onToggle={id=>setData(d=>toggleBoost(d,id))}/></Dialog>}
    {browsePage&&<footer className="footer"><span>© {new Date().getFullYear()} Rebur</span><nav aria-label="Footer"><button onClick={()=>go('settings','support')}>Contact support</button><button onClick={()=>setModal({kind:'about'})}>About</button><button onClick={()=>setModal({kind:'terms'})}>Terms</button><button onClick={()=>setModal({kind:'privacy'})}>Privacy</button><button onClick={()=>setModal({kind:'guidelines'})}>Guidelines</button></nav></footer>}
    {toast&&<div className="toast" role="status"><Check size={16}/>{toast}<button className="icon-button" aria-label="Dismiss notification" onClick={()=>setToast('')}><X size={15}/></button></div>}
    {composing&&<Dialog close={()=>setComposing(false)}>{composer}</Dialog>}
    {termsAcceptanceRequired&&me&&!(route.page==='settings'&&route.value==='support')&&<Dialog wide close={()=>{}} title="Please review Rebur’s updated terms"><p className="dialog-description">Please review and accept the updated Terms of Service, Privacy Policy, and Community Guidelines to continue using Rebur.</p><div className="legal-consent"><label><input type="checkbox" checked={termsConsentChecked} onChange={event=>setTermsConsentChecked(event.target.checked)}/>I agree to Rebur’s current Terms of Service, Privacy Policy, and Community Guidelines.</label><div><button type="button" className="link" onClick={()=>setModal({kind:'terms'})}>Read Terms</button><button type="button" className="link" onClick={()=>setModal({kind:'privacy'})}>Read Privacy Policy</button><button type="button" className="link" onClick={()=>setModal({kind:'guidelines'})}>Read Guidelines</button></div></div>{termsAcceptanceError&&<p className="form-error" role="alert">{termsAcceptanceError}</p>}<button className="button primary full-width" disabled={!termsConsentChecked} onClick={async()=>{setTermsAcceptanceError('');try{const response=await fetch('/api/auth/terms/accept',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({acceptTerms:true})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not save your acceptance.');setTermsAcceptanceRequired(false);setTermsConsentChecked(false);void syncSocial().catch(()=>undefined);void refreshPublicPosts().catch(()=>undefined);setToast('Thank you for reviewing Rebur’s updated terms.');}catch(error){setTermsAcceptanceError(error instanceof Error?error.message:'Could not save your acceptance.');}}}>Accept and continue</button></Dialog>}
    {modal&&<Dialog wide={['terms','privacy','guidelines'].includes(modal.kind)} title={modal.kind==='account'?(authVerification?'Verify your sign-in':'Join Rebur'):modal.kind==='editProfile'?'Edit profile':modal.kind==='boost'?'Boost post':modal.kind==='disableTwoStep'?'Turn off two-step verification':modal.kind==='edit'?`Edit your ${modal.type}`:modal.kind==='delete'?`Delete this ${modal.type}?`:modal.kind==='report'?(modal.type==='profile'?'Report profile':'Report a contribution'):modal.kind==='repost'?'Repost':modal.kind==='about'?'About Rebur':modal.kind==='terms'?'Terms of Service':modal.kind==='privacy'?'Privacy Policy':'Community Guidelines'} close={()=>{if(modal.kind==='account'){setComposeAfterAccount(false);setAuthVerification(false);}setModal(null);}}>
      {modal.kind==='disableTwoStep'&&<DisableTwoStepForm local={local} onCancel={()=>setModal(null)} onConfirm={async password=>{
        await setTwoStep(false,password);
        setModal(current=>current?.kind==='disableTwoStep'?null:current);
      }}/>}
      {modal.kind==='account'&&<AccountForm data={data} onVerificationChange={setAuthVerification} onCreate={(p,twoStep)=>{setAuthVerification(false);setTwoStepEnabled(!!twoStep);setData(d=>({...d,people:[...d.people,p],current:p.id,preferences:{...d.preferences,[p.id]:'home'}}));setModal(null);if(composeAfterAccount){setComposing(true);setComposeAfterAccount(false);}setToast(`Welcome, ${p.name.split(' ')[0]}. Your draft is available.`);}} onSelect={id=>{setAuthVerification(false);setData(d=>({...d,current:id}));setModal(null);if(composeAfterAccount){setComposing(true);setComposeAfterAccount(false);}setToast('Signed in to Rebur.');}}/>}
      {modal.kind==='editProfile'&&me&&<ProfileForm me={me} onSave={saveProfile}/>}
      {modal.kind==='edit'&&(()=>{const target=modal.type==='post'?data.posts.find(item=>item.id===modal.id):undefined;if(target?.blocks?.length)return <EditBlocksForm texts={target.blocks.flatMap(block=>block.type==='text'?[block.text]:[])} hasMedia={target.blocks.some(block=>block.type==='media')} onSave={texts=>saveEditedBlocks(modal.id!,texts)}/>;return (<EditForm text={(modal.type==='post'?data.posts:data.replies).find(p=>p.id===modal.id)?.text||''} type={modal.type!} onSave={text=>saveEditedText(modal.id!,modal.type!,text)}/>);})()}
      {modal.kind==='repost'&&repostTarget&&<RepostForm post={repostTarget} author={person(repostTarget.author)} reposter={me} onCancel={()=>setModal(null)} onSubmit={async comment=>{const blockedMention=data.people.find(person=>mentionsInText(data,comment).includes(person.id)&&!canMentionUser(data,me!.id,person.id));if(blockedMention){setToast(`@${blockedMention.username} does not allow mentions from your account.`);return;}const original=modal.id!;if(isPublicServer()){try{const response=await fetch('/api/posts',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({text:comment,...(modal.type==='reply'?{quotedReply:original}:{quotedPost:original})})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not repost this post.');setModal(null);if(result.post?.status==='published'){await refreshPublicPosts([result.post.id,modal.type==='reply'?(repostTarget as Reply).post:original]);go('post',result.post.id,me?.username);setToast('Your repost is published.');}else setToast(result.message||'Your repost is held for moderation.');}catch(error){setToast(error instanceof Error?error.message:'Could not repost this post.');}return;}const id=uid(),created=Date.now();if(modal.type==='reply'&&!toggleReplyRepost(data,original,created,comment,id).posts.some(post=>post.id===id)){setToast('Only replies in public conversations can be reposted.');return;}setData(d=>{const next=modal.type==='reply'?toggleReplyRepost(d,original,created,comment,id):toggleRepost(d,original,created,comment,id);if(!next.posts.some(post=>post.id===id))return next;const source=modal.type==='reply'?d.replies.find(reply=>reply.id===original):d.posts.find(post=>post.id===original);const sourcePost=source&&'post' in source?source.post:original;const notices=[...makeNotices(d,me!.id,sourcePost,'repost',`${me!.name} reposted your ${modal.type==='reply'?'reply':'post'}.`,source?[source.author]:[],created),...makeNotices(d,me!.id,id,'mention',`${me!.name} mentioned you in a repost.`,mentionsInText(d,comment),created)];return {...next,notices:[...next.notices,...notices]};});setModal(null);go('post',id,me?.username);setToast('Your repost is published.');}}/>}
      {modal.kind==='delete'&&<><p className="dialog-description">{modal.type==='post'?'This removes the post and all its replies.':'This removes your reply.'} This cannot be undone.</p><div className="dialog-actions"><button className="button secondary" onClick={()=>setModal(null)}>Keep it</button><button className="button danger" onClick={()=>{if(modal.type==='post'){void deleteOwnPost(modal.id!);return;}void deleteOwnReply(modal.id!);}}>Delete {modal.type}</button></div></>}
      {modal.kind==='report'&&<ReportForm onSubmit={async(category,description)=>{if(local){setData(d=>({...d,reports:[...d.reports,{id:uid(),user:me!.id,target:modal.id!,targetKind:modal.type,reason:`${category}: ${description}`,created:Date.now()}]}));setModal(null);setToast('Test report saved on this browser.');return;}const response=await fetch('/api/reports',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({targetKind:modal.type,targetId:modal.id,category,description})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not submit report.');setModal(null);setToast('Report sent to Rebur moderation.');}}/>}

      {modal.kind==='boost'&&data.posts.find(p=>p.id===modal.id&&p.author===me?.id)&&<BoostForm data={data} post={data.posts.find(p=>p.id===modal.id)!} onAnalytics={()=>{setModal(null);setAnalyticsOpenId(modal.id!);}} onCreate={(plan,placements,keywords)=>{const id=modal.id!;setData(d=>createBoost(d,id,plan,placements,keywords));setModal(null);setAnalyticsOpenId(id);setToast('Boost preview created. No payment was taken.');}}/>}
      {modal.kind==='about'&&<div className="prose"><p>Find posts and profiles, follow accounts, and share updates with text, images, and video. Reply to posts, save them for later, and decide who can follow you.</p><div className="about-principles"><span><Search/>Search public posts and profiles.</span><span><Users/>Follow accounts and join conversations.</span><span><Compass/>Set your account to public or private.</span></div><p>Search results are ordered by relevance. Follower counts do not affect search ranking.</p></div>}
      {modal.kind==='terms'&&<TermsOfService onContact={()=>{setModal(null);go('settings','support');}}/>}
      {modal.kind==='privacy'&&<PrivacyPolicy onContact={()=>{setModal(null);go('settings','support');}}/>}
      {modal.kind==='guidelines'&&<CommunityGuidelines onContact={()=>{setModal(null);go('settings','support');}}/>}
    </Dialog>}
  </div>;
}
function DisableTwoStepForm({local,onCancel,onConfirm}:{local:boolean;onCancel:()=>void;onConfirm:(password:string)=>Promise<void>}){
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

function AccountForm({data,onCreate,onSelect,onVerificationChange}:{data:Data;onCreate:(p:Person,twoStepEnabled?:boolean)=>void;onSelect:(id:string)=>void;onVerificationChange:(active:boolean)=>void}) {
  return isLocalMode()?<LocalAccountForm data={data} onCreate={onCreate} onSelect={onSelect}/>:<ServerAccountForm data={data} onCreate={onCreate} onSelect={onSelect} onVerificationChange={onVerificationChange}/>;
}
function ServerAccountForm({data,onCreate,onSelect,onVerificationChange}:{data:Data;onCreate:(p:Person,twoStepEnabled?:boolean)=>void;onSelect:(id:string)=>void;onVerificationChange:(active:boolean)=>void}) {
  const [mode,setMode]=useState<'signup'|'login'>('login');
  const [name,setName]=useState('');const [username,setUsername]=useState('');const [email,setEmail]=useState('');const [password,setPassword]=useState('');
  const [acceptTerms,setAcceptTerms]=useState(false);const [legal,setLegal]=useState<'terms'|'privacy'|'guidelines'|null>(null);
  const [challenge,setChallenge]=useState<{id:string;resendAt:number;emailHint?:string}|null>(null);const [code,setCode]=useState('');const [seconds,setSeconds]=useState(0);
  const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);const [forgotBusy,setForgotBusy]=useState(false);const [showPassword,setShowPassword]=useState(false);const [unverified,setUnverified]=useState(false);
  useEffect(()=>{if(!challenge)return;const tick=()=>setSeconds(Math.max(0,Math.ceil((challenge.resendAt-Date.now())/1000)));tick();const timer=window.setInterval(tick,1000);return()=>window.clearInterval(timer);},[challenge]);
  const resend=async()=>{
    if(busy||forgotBusy)return;
    setBusy(true);setError('');setMessage('');
    try{
      const response=await fetch('/api/auth/verification/resend',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({email})});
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
      const response=await fetch('/api/auth/login/resend',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({challengeId:challenge.id})});
      const result=await response.json().catch(()=>({}));
      if(typeof result.resendAt==='number')setChallenge({...challenge,resendAt:result.resendAt});
      if(!response.ok)throw new Error(result.error||'Could not resend the sign-in code.');
      setCode('');setMessage('A new sign-in code has been sent.');
    }catch(error){setError(error instanceof Error?error.message:'Could not resend the sign-in code.');}
    finally{setBusy(false);}
  };
  const submit=async(event:FormEvent)=>{event.preventDefault();if(busy||forgotBusy)return;const normalizedEmail=email.trim().toLowerCase();if(email!==normalizedEmail)setEmail(normalizedEmail);setBusy(true);setError('');setMessage('');setUnverified(false);try{
    if(challenge){const response=await fetch('/api/auth/login/verify-code',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({challengeId:challenge.id,code})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not verify the sign-in code.');const user=result.user;onCreate({id:user.id,name:user.name,username:user.username,bio:'',color:'sage'},user.twoStepEnabled===true);return;}
    const response=await fetch(mode==='signup'?'/api/auth/signup':'/api/auth/login',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(mode==='signup'?{name,username,email:normalizedEmail,password,acceptTerms}:{identifier:normalizedEmail,password})});const result=await response.json().catch(()=>({}));if(!response.ok){const deliveryFailed=result.code==='verification_delivery_failed';setUnverified(result.code==='email_not_verified'||deliveryFailed);if(deliveryFailed){setMode('login');setPassword('');}throw new Error(result.error||'Account request failed.');}
    if(mode==='signup'){setMode('login');setPassword('');setMessage(result.message||'Check your email. Your verification link will sign you in automatically.');return;}
    if(result.twoStepRequired){setChallenge({id:result.challengeId,resendAt:result.resendAt,emailHint:result.emailHint});setPassword('');setCode('');setMessage('A six-digit sign-in code was sent to your email.');onVerificationChange(true);return;}
    const user=result.user;onCreate({id:user.id,name:user.name,username:user.username,bio:'',color:'sage'},user.twoStepEnabled===true);
  }catch(e){setError(e instanceof Error?e.message:'Account request failed.');}finally{setBusy(false);}};
  const forgot=async()=>{const normalizedEmail=email.trim().toLowerCase();if(!normalizedEmail){setError('Enter your email first.');return;}setForgotBusy(true);setError('');setMessage('');try{const response=await fetch('/api/auth/password/forgot',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({email:normalizedEmail})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not request a password reset.');setMessage(result.message||'If an account exists, a reset link is on its way.');}catch(error){setError(error instanceof Error?error.message:'Could not request a password reset.');}finally{setForgotBusy(false);}};
  const switchMode=()=>{setChallenge(null);onVerificationChange(false);setCode('');setAcceptTerms(false);setMode(mode==='signup'?'login':'signup');setError('');setMessage('');};
  if(challenge)return <section className="login-verification-page" aria-labelledby="login-verification-title"><button type="button" className="link verification-back" disabled={busy} onClick={()=>{setChallenge(null);onVerificationChange(false);setCode('');setError('');setMessage('Enter your password to restart sign-in.');}}><ArrowLeft size={15}/>Back to sign in</button><div className="login-verification-copy"><span className="verification-kicker">SECURITY CHECK</span><h2 id="login-verification-title">Check your email</h2><p>Enter the six-digit sign-in code we sent to</p><strong className="verification-email">{challenge.emailHint||'your verified email'}</strong><small>The code expires in 10 minutes. Keep this page open while you check your inbox.</small></div><form className="stack-form login-verification-form" onSubmit={submit}><label htmlFor="login-verification-code">Sign-in verification code<input id="login-verification-code" autoFocus autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,6))} maxLength={6} required/></label>{error&&<p role="alert" className="form-error">{error}</p>}{message&&<p role="status" className="verification-message">{message}</p>}<button className="button primary full-width" disabled={busy||code.length!==6}>{busy?'Verifying…':'Verify and sign in'}<ArrowRight size={16}/></button></form><div className="login-code-actions verification-actions"><button type="button" className="link" disabled={busy||seconds>0} onClick={()=>void resendCode()}>{seconds>0?`Resend code in ${seconds}s`:'Resend code'}</button><button type="button" className="link" disabled={busy} onClick={()=>{setChallenge(null);onVerificationChange(false);setCode('');setError('');setMessage('Enter your password to use a different account.');setEmail('');}}>Use a different account</button></div></section>;
  return <><p className="dialog-description">{mode==='signup'?'Create a Rebur account. We’ll email you a verification link before sign in.':'Sign in with your verified Rebur account.'}</p><form className="stack-form auth-form" autoComplete="on" onSubmit={submit}>
    {mode==='signup'&&<><label>Your name<input autoComplete="name" value={name} onChange={e=>setName(e.target.value)} maxLength={50} required/></label><label>Username<div className="username-input"><span>@</span><input autoComplete="username" value={username} onChange={e=>setUsername(e.target.value.toLowerCase())} minLength={3} maxLength={20} pattern="[a-z0-9_]{3,20}" required/></div><small>3–20 letters, numbers, or underscores.</small></label></>}
    <label>{mode==='signup'?'Email':'Email or username'}<input type={mode==='signup'?'email':'text'} autoComplete={mode==='signup'?'email':'username'} value={email} onChange={e=>setEmail(e.target.value)} maxLength={254} required/></label>
    <label>Password<div className="auth-password-field"><input type={showPassword?'text':'password'} autoComplete={mode==='signup'?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)} minLength={mode==='signup'?12:undefined} maxLength={128} required/><button type="button" className="auth-password-toggle" aria-label={showPassword?'Hide password':'Show password'} onClick={()=>setShowPassword(value=>!value)}><Eye size={16}/></button></div>{mode==='signup'&&<small>At least 12 characters.</small>}</label>
    {mode==='signup'&&<div className="legal-consent"><label><input type="checkbox" checked={acceptTerms} onChange={event=>setAcceptTerms(event.target.checked)} required/>I agree to Rebur’s Terms of Service, Privacy Policy, and Community Guidelines.</label><div><button type="button" className="link" onClick={()=>setLegal('terms')}>Read Terms</button><button type="button" className="link" onClick={()=>setLegal('privacy')}>Read Privacy</button><button type="button" className="link" onClick={()=>setLegal('guidelines')}>Read Guidelines</button></div></div>}
    {error&&<p role="alert" className="form-error auth-feedback">{error}</p>}{message&&<p role="status" className="auth-feedback auth-success">{message}</p>}{unverified&&<button type="button" className="link" disabled={busy||forgotBusy} onClick={()=>void resend()}>Resend verification email</button>}
    <button className="button primary full-width" disabled={busy||forgotBusy}>{busy?'Please wait…':mode==='signup'?'Create account':'Sign in'}<ArrowRight size={16}/></button>
    {mode==='login'&&<button type="button" className="link auth-recovery" disabled={forgotBusy||busy} onClick={()=>void forgot()}>{forgotBusy?'Sending reset link…':'Forgot password?'}</button>}
    <p className="fine-print">{mode==='signup'?'Your password is stored as a one-way hash. Email verification is required.':'Sign in works only after verifying your email.'} Any draft you started will stay in place.</p>
    <button type="button" className="link" disabled={busy||forgotBusy} onClick={switchMode}>{mode==='signup'?'Already have an account? Sign in':'Need an account? Create one'}</button>
  </form>{legal&&<Dialog wide title={legal==='terms'?'Terms of Service':legal==='privacy'?'Privacy Policy':'Community Guidelines'} close={()=>setLegal(null)}>{legal==='terms'?<TermsOfService/>:legal==='privacy'?<PrivacyPolicy/>:<CommunityGuidelines/>}</Dialog>}</>;
}
function EditForm({text,type,onSave}:{text:string;type:'post'|'reply';onSave:(text:string)=>void}) {
  const MAX_POST_CHARS=postCharacterLimit();
  const [value,setValue]=useState(text);
  const valid=!!value.trim()&&(type!=='post'||value.length<=MAX_POST_CHARS);
  return <form className="stack-form notes-composer edit-composer" onSubmit={e=>{e.preventDefault();if(valid)onSave(value.trim());}}>
    <textarea aria-label={type==='post'?'Edit post':'Edit reply'} autoFocus value={value} onChange={e=>setValue(e.target.value)} rows={8} maxLength={type==='post'?MAX_POST_CHARS:3000} required/>
    <div className="edit-composer-bottom">{type==='post'&&<small>{value.length.toLocaleString()} / {MAX_POST_CHARS.toLocaleString()}</small>}<button className="button primary" disabled={!valid}>Save changes</button></div>
  </form>;
}
function RepostForm({post,author,reposter,onCancel,onSubmit}:{post:Pick<Post,'text'>;author?:Person;reposter?:Person;onCancel:()=>void;onSubmit:(comment:string)=>void|Promise<void>}) {
  const MAX_POST_CHARS=postCharacterLimit();
  const [comment,setComment]=useState(''),[busy,setBusy]=useState(false);
  return <form className="stack-form" onSubmit={async e=>{e.preventDefault();if(busy||comment.length>MAX_POST_CHARS)return;setBusy(true);try{await onSubmit(comment.trim());}finally{setBusy(false);}}}>
    <p className="dialog-description">Add a comment to your repost, or repost without one.</p>
    <div className="repost-composer-person"><Avatar person={reposter}/><PersonName person={reposter}/></div>
    <label>Your comment<textarea autoFocus value={comment} onChange={e=>setComment(e.target.value)} rows={3} maxLength={MAX_POST_CHARS} placeholder="Write a comment…"/></label>
    <div className="quoted-post repost-composer-quote"><div className="repost-identity"><Avatar person={author} size="small"/><PersonName person={author}/></div><p className="quoted-post-body"><PreviewText text={post.text} maxLines={4}/></p></div>
    <div className="dialog-actions"><button type="button" className="button secondary" onClick={onCancel}>Cancel</button><button className="button primary" disabled={busy}><Repeat2 size={16}/>{busy?'Reposting…':'Repost'}</button></div>
  </form>;
}
function ReportForm({onSubmit}:{onSubmit:(category:string,description:string)=>Promise<void>}) {
  const [category,setCategory]=useState('spam');const [description,setDescription]=useState('');const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  return <form className="stack-form" onSubmit={async event=>{event.preventDefault();setBusy(true);setError('');try{await onSubmit(category,description.trim());}catch(reason){setError(reason instanceof Error?reason.message:'Could not send this report.');}finally{setBusy(false);}}}><p className="dialog-description">{isLocalMode()?'Test reports stay in this browser.':'Reports are sent to Rebur’s moderation queue. Avoid including unnecessary sensitive details.'}</p><label>Reason<select value={category} onChange={event=>setCategory(event.target.value)}><option value="spam">Spam or misleading content</option><option value="harassment">Harassment or threats</option><option value="safety_concern">Safety concern</option><option value="impersonation">Impersonation</option><option value="privacy">Private information</option><option value="other">Other</option></select></label><label>Details (optional)<textarea value={description} onChange={event=>setDescription(event.target.value)} maxLength={2000} rows={3}/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy}>{busy?'Sending…':'Send report'}</button></form>;
}
function ProfileContributions({data,profile,postIds,loading,postCard,replyCard,empty}:{
  data:Data;profile:Person;postIds:string[]|null;loading:boolean;
  postCard:(post:Post)=>ReactNode;replyCard:(post:Post,reply:Reply)=>ReactNode;
  empty:(title:string,body:string,icon?:ReactNode)=>ReactNode;
}) {
  const [tab,setTab]=useState<'posts'|'reposts'|'replies'>('posts');
  const contributions=data.posts.filter(post=>post.author===profile.id&&(!postIds||postIds.includes(post.id)));
  const posts=contributions.filter(p=>!p.quotedPost&&!p.quotedReply).slice().sort((a,b)=>b.created-a.created);
  const blocked=data.current?data.blocks[data.current]||[]:[];
  const reposts=contributions.filter(p=>p.quotedPost||p.quotedReply).slice().sort((a,b)=>b.created-a.created);
  const visiblePosts=new Map(data.posts.filter(post=>!blocked.includes(post.author)).map(post=>[post.id,post]));
  const replies=data.replies.flatMap(reply=>{
    if(reply.parent||reply.author!==profile.id)return [];
    const post=visiblePosts.get(reply.post);
    return post?[{post,reply}]:[];
  });
  return <><div className="profile-tabs" role="tablist" aria-label="Profile contributions">
    <button role="tab" aria-selected={tab==='posts'} onClick={()=>setTab('posts')}>Posts <span>{posts.length}</span></button>
    <button role="tab" aria-selected={tab==='reposts'} onClick={()=>setTab('reposts')}>Reposts <span>{reposts.length}</span></button>
    <button role="tab" aria-selected={tab==='replies'} onClick={()=>setTab('replies')}>Replies <span>{replies.length}</span></button>
  </div><div role="tabpanel">{tab==='posts'?(posts.length?posts.map(postCard):loading?null:empty('No posts yet.','Posts you publish will appear here.')):tab==='reposts'?(reposts.length?reposts.map(postCard):loading?null:empty('No reposts yet.','Posts you repost will appear here.')):replies.length?replies.map(({post,reply})=>replyCard(post,reply)):empty('No replies yet.','Replies will appear here.')}</div></>;
}
