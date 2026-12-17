import {BetaNotice,WaitlistStatus} from '../features/beta/BetaNotice';
import {Footer} from '../shared/ui/Footer';
import {saveSubmission,removeSubmission,loadSubmissions,orderSubmissions} from '../shared/storage/submission-storage';
import {ConversationPreview,PostBylineMeta} from '../features/conversation/ReplyPreview';
import {ConversationSheet} from '../features/conversation/ConversationSheet';
import {conversationAncestors,conversationReplyTarget,replyFeedback,likedContributions,savedContributions,previousReplyView,type ReplyConversationHistory} from '../features/conversation/conversation';
import {mergePublicContent} from '../features/feed/merge-public-content';
import {useDiscovery} from '../features/discovery/useDiscovery';
import {getTurnstileToken,prepareTurnstile} from '../shared/security/turnstile';
import {createStateWriter} from '../shared/state/state-writer';
import {useOptimisticData} from '../shared/state/useOptimisticData';
import {actionRequest} from '../shared/state/optimistic-actions';
import {feedback,following,blocking,repostState,putPost,putReply,deleteReply} from '../features/social/social-changes';
import {LocalGate, LocalAccountForm, LOCAL_TEST_PASSCODE} from '../features/local-testing/LocalGate';
import {LOCAL_DATA_KEY, loadLocalData} from '../features/local-testing/local-data';
import {saveLocalMedia, removeLocalMedia} from '../shared/browser/local-media';
import {appFetch as fetch, isLocalMode, isLocalPath, isPublicServer, LOCAL_PREFIX, LOCAL_TESTING_ENABLED, MAX_POST_MEDIA, MAX_POST_VIDEOS, MAX_POST_IMAGE_BYTES, MAX_POST_VIDEO_BYTES, MAX_POST_VIDEO_DURATION_SECONDS, PUBLIC_MEDIA_UPLOADS_ENABLED, postCharacterLimit} from '../shared/runtime/app-mode';
import {AnalyticsPage} from '../features/creator/CreatorTools';
import {Avatar} from '../shared/ui/Avatar';
import {PersonName} from '../shared/ui/PersonName';
import {VerifiedBadge} from '../shared/ui/VerifiedBadge';
import {SearchGreeting} from '../shared/ui/SearchGreeting';
import {Dialog} from '../shared/ui/Dialog';
import {LinkifiedText} from '../shared/ui/LinkifiedText';
import {VersionHistoryDialog,type ContentVersion,type HistoryTarget} from '../features/conversation/VersionHistoryDialog';
import {PostComposerAuthor,ComposerMediaRow,PostAudienceSelect,ComposerMediaControls} from '../features/composer/ComposerControls';
import {ProfileForm,type ProfileDetails} from '../features/profile/ProfileForm';
import {ProfileConnections,type ConnectionList} from '../features/profile/ProfileConnections';
import {SettingsPage,settingsPageTitle} from '../features/account/SettingsPage';
import {PageBar} from '../shared/ui/PageBar';
import {ContactSupport,HelpFaq} from '../features/support/Support';
import {getSettings,indexingDirective,updateSettings,clearFeedActivity,filterMutedContent,canMentionUser,canReplyToPost,canViewPostAudience,mentionsInText,notificationsEnabled,type PostAudience} from '../domain/settings';
import {personalizedFeed,recordEngagement,votePost,searchContext,readingThresholdMs} from '../features/discovery/ranking';
import {useEngagement,type EntryContext} from '../features/discovery/useEngagement';
import {SearchPreview} from '../features/discovery/SearchPreview';
import {PreviewText} from '../shared/ui/PreviewText';
import {MediaSet,PostMedia,removeMedia,isSupportedMediaFile,isVideoFile} from '../features/media/media';
import { redirect, useLocation, useNavigate, useNavigationType, useLoaderData, type LoaderFunctionArgs } from 'react-router';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Camera, Copy, Image as ImageIcon, Sparkles } from 'lucide-react';
import { MessagesPage } from '../features/messages/MessagesPage';
import { usePullToRefresh } from '../shared/hooks/pull-to-refresh';
import { useOverlayHistory } from '../shared/hooks/overlay-history';
import { VideoViewer, ViewerCaption, type VideoViewerItem } from '../features/media/VideoViewer';
import { HomeIcon, MessagesIcon, ProfileIcon } from '../shared/ui/NavIcons';
import { ArrowLeft, ArrowRight, Bell, BarChart3, Bookmark, Check, ChevronRight, Compass, Eye, EyeOff, Flag, LockKeyhole, ThumbsUp, ThumbsDown, Share2, LogOut, Mail, MessageCircle, Pencil, Plus, Search, Repeat2, Settings, Shield, Shuffle, Trash2, Users, X } from 'lucide-react';
import { attachmentsOf, blocksSummary, normalizeDraft, type DraftBlock, excerptOf, postGroups, previewGroups, PREVIEW_LINES, type PostBlock, type PostGroup,  feedEntries, directReplies, replyDescendantCount, replyThreadRoot, toggleRepost, toggleReplyRepost, emptyData, removePost, recordPostView, guestViewerId, toggle, uid, type Data, type Person, type Post, type Reply, type Notice, toggleFollow, resolveFollowRequest } from '../domain/model';

import { buildConversationIndex, searchConversations, matchingReply, chooseSurpriseCandidate, searchPreviewGroups, searchPreviewTarget, surpriseCandidates } from '../features/discovery/search';
import {clearComposerDraft,loadComposerDraft,saveComposerDraft} from '../features/composer/draft-storage';
import {CommunityGuidelines,PrivacyPolicy,TermsOfService} from '../features/legal/LegalDocuments';
import legalVersion from '../features/legal/legal-version.json';
import { routeHref as resolveRoute, readRoute as parseRoute, notFoundHref, notFoundDisplayUrl, normalizeRouteDataUrl, defaultTab, guestSearchHref, homepagePreference, type Route } from '../shared/routing/navigation';
import {loadRouteData} from './route-data.server';
import '../features/account/account.css';
type UploadBlock=Omit<Extract<DraftBlock,{type:'media'}>,'file'> & {file?:File;name?:string;kind?:'image'|'video'};
type PostSnapshotBlock=Extract<DraftBlock,{type:'text'}>|UploadBlock;
function draftMediaLimitError(blocks:DraftBlock[]){const media=blocks.filter((block):block is Extract<DraftBlock,{type:'media'}>=>block.type==='media');if(media.length>MAX_POST_MEDIA)return `A post can include up to ${MAX_POST_MEDIA} media items. Remove the extra item before uploading.`;if(media.filter(block=>isVideoFile(block.file)).length>MAX_POST_VIDEOS)return `A post can include no more than ${MAX_POST_VIDEOS} video. Remove the extra video before uploading.`;return null;}
type Modal = {kind:'account'|'editProfile'|'about'|'delete'|'edit'|'repost'|'disableTwoStep'; id?:string; type?:'post'|'reply'} | {kind:'report';id:string;type:'post'|'reply'|'profile'} | null;
const relative=(n:number)=>{const h=Math.max(0,Math.floor((Date.now()-n)/3600000));return h<1?'Just now':h<24?`${h}h ago`:`${Math.floor(h/24)}d ago`;};
type NoticeKind=NonNullable<Notice['kind']>;
function makeNotices(data:Data,actor:string,post:string,kind:NoticeKind,text:string,recipients:string[],created=Date.now()):Notice[]{
  const target=data.posts.find(item=>item.id===post);
  return [...new Set(recipients)].filter(user=>user!==actor&&(!target||canViewPostAudience(data,target,user))&&
    data.people.some(person=>person.id===user)&&notificationsEnabled(data,user,kind==='followRequest'?'follow':kind))
    .map(user=>({id:uid(),user,actor,post,kind,text,read:false,created}));
}
type ReplyViewProps={replies:Reply[];person:(id:string)=>Person|undefined;hold:(id:string,author:string)=>Record<string,unknown>;more:(id:string,author:string)=>ReactNode;actions:(reply:Reply)=>ReactNode;onOpen:(id:string)=>void;onProfile:(id:string)=>void;openHistory:(type:HistoryTarget['type'],id:string,text:string,versions?:ContentVersion[])=>void};
const compactNumber=(n:number)=>new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n);
function ReplyArticle({reply,detail=false,...v}:ReplyViewProps&{reply:Reply;detail?:boolean}) {
  return <article className={detail?'reply reply-detail':'reply'} {...v.hold(reply.id,reply.author)}>{v.more(reply.id,reply.author)}
    <button type="button" className="reply-author-avatar" aria-label={'View '+(v.person(reply.author)?.name||'reply author')+' profile'} onClick={()=>v.onProfile(reply.author)}><Avatar person={v.person(reply.author)} size="small"/></button>
    <div className="reply-main">
      <div className="reply-header"><button type="button" className="reply-author-profile" aria-label={'View @'+(v.person(reply.author)?.username||'unknown')+' profile'} onClick={()=>v.onProfile(reply.author)}><PersonName person={v.person(reply.author)}/></button><PostBylineMeta entry={reply} timeLabel={relative(reply.created)} onHistory={()=>v.openHistory('reply',reply.id,reply.text,reply.history)}/></div>
      <p>{detail?<LinkifiedText text={reply.text}/>:<button type="button" className="reply-content-open" title={'Open reply by '+(v.person(reply.author)?.name||'author')} onClick={()=>v.onOpen(reply.id)}>{reply.text}</button>}</p>
      {v.actions(reply)}
    </div>
  </article>;
}
function ReplyEntry({reply,...v}:ReplyViewProps&{reply:Reply}) {
  return <div className="reply-entry"><ReplyArticle reply={reply} {...v}/></div>;
}
function ReplyPanel({postId,parentId,roots,originalPost,originalContext,scrollPositions,pageScroll=false,anchor:startAt='replies',...v}:ReplyViewProps&{postId:string;parentId?:string;roots:Reply[];originalPost:ReactNode;originalContext:ReactNode;scrollPositions:Map<string,number>;pageScroll?:boolean;anchor?:'post'|'replies'}) {
  const viewRef=useRef<HTMLDivElement>(null),selectedRef=useRef<HTMLDivElement>(null),historyRef=useRef<HTMLDivElement>(null);
  const parent=parentId?v.replies.find(reply=>reply.id===parentId):undefined;
  const ancestors=parent?conversationAncestors(v.replies,parent.id):[];
  const children=parent?directReplies(v.replies,parent.id):roots;
  useLayoutEffect(()=>{
    const panel=viewRef.current;
    if(!panel)return;
    const key=postId+':'+(parentId||'post'),saved=scrollPositions.get(key);
    if(parentId)panel.focus({preventScroll:true});
    const scroller:HTMLElement|Window=pageScroll?window:panel;
    const read=()=>pageScroll?window.scrollY:panel.scrollTop;
    const write=(y:number)=>{if(pageScroll)window.scrollTo(0,y);else panel.scrollTop=y;};
    const top=(element:HTMLElement)=>pageScroll?element.getBoundingClientRect().top+window.scrollY:element.offsetTop;
    let userScrolled=false;
    const align=()=>{
      if(userScrolled)return;
      if(saved!==undefined){write(saved);return;}
      if(parentId){if(selectedRef.current)write(Math.max(0,top(selectedRef.current)-(pageScroll?64:12)));return;}
      if(pageScroll||startAt==='post'){write(0);return;}
      const anchor=panel.querySelector<HTMLElement>('.conversation-original .post-footer')||panel.querySelector<HTMLElement>('.conversation-replies-heading');
      write(Math.max(0,(anchor?.offsetTop??0)-56));
    };
    const markScrolled=()=>{userScrolled=true;};
    const remember=()=>scrollPositions.set(key,read());
    align();
    const observer=new ResizeObserver(align);
    if(historyRef.current)observer.observe(historyRef.current);
    observer.observe(panel);
    scroller.addEventListener('wheel',markScrolled,{passive:true});scroller.addEventListener('touchstart',markScrolled,{passive:true});scroller.addEventListener('pointerdown',markScrolled,{passive:true});scroller.addEventListener('keydown',markScrolled);
    if(pageScroll)window.addEventListener('scroll',remember,{passive:true});
    return()=>{if(!pageScroll)remember();observer.disconnect();scroller.removeEventListener('wheel',markScrolled);scroller.removeEventListener('touchstart',markScrolled);scroller.removeEventListener('pointerdown',markScrolled);scroller.removeEventListener('keydown',markScrolled);if(pageScroll)window.removeEventListener('scroll',remember);};
  },[postId,parentId,scrollPositions,pageScroll,startAt]);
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
function AutoTextarea({value,onChange,onCaret,placeholder,label,autoFocus,maxLength,rows=1}:{value:string;onChange:(value:string)=>void;onCaret?:(position:number)=>void;placeholder:string;label:string;autoFocus?:boolean;maxLength:number;rows?:number}) {
  const ref=useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(()=>{
    const element=ref.current;
    if(!element)return;
    const resize=()=>{
      element.style.height='auto';
      if(element.scrollHeight){
        const borderHeight=element.offsetHeight-element.clientHeight;
        element.style.height=`${element.scrollHeight+borderHeight}px`;
      }
    };
    resize();
    let width=element.clientWidth;
    const observer=new ResizeObserver(()=>{
      if(element.clientWidth===width)return;
      width=element.clientWidth;
      resize();
    });
    observer.observe(element);
    return()=>observer.disconnect();
  },[value,rows]);
  const caret=()=>onCaret?.(ref.current?.selectionStart??0);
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
type PostEdit={audience?:PostAudience;blocks?:PostBlock[]};
function postContentSignature(blocks:PostBlock[]){
  return JSON.stringify(blocks.flatMap(block=>block.type==='media'?[['media',block.attachment.id]]:block.text.trim()?[['text',block.text.trim()]]:[]));
}
function initialPostBlocks(post:Post):PostBlock[]{
  const stored:PostBlock[]=post.blocks?.length?post.blocks:attachmentsOf(post).map(attachment=>({type:'media' as const,attachment}));
  return stored.some(block=>block.type==='text')?stored:[{type:'text',text:post.text},...stored];
}
function EditPostForm({post,author,dataSaver,onSave}:{post:Post;author?:Person;dataSaver:boolean;onSave:(edit:PostEdit)=>void}){
  const limit=postCharacterLimit();
  const [initialBlocks]=useState(()=>initialPostBlocks(post).map((block,index)=>({...block,key:index})));
  const [blocks,setBlocks]=useState(initialBlocks);
  const originalAudience=post.audience||'everyone';
  const [audience,setAudience]=useState(originalAudience);
  const {text,attachments}=blocksSummary(blocks);
  const textLength=Math.max(text.length,blocks.reduce((total,block)=>total+(block.type==='text'?block.text.length:0),0));
  const contentChanged=postContentSignature(initialBlocks)!==postContentSignature(blocks);
  const audienceChanged=audience!==originalAudience;
  const valid=(audienceChanged||contentChanged)&&textLength<=limit&&
    (text||attachments.length||post.quotedPost||post.quotedReply);
  const move=(index:number,direction:-1|1)=>setBlocks(current=>{
    const next=[...current],target=index+direction;
    [next[index],next[target]]=[next[target],next[index]];
    return next;
  });

  return <form className="composer notes-composer create-post-composer edit-post-composer" onSubmit={event=>{
    event.preventDefault();
    if(valid)onSave({
      ...(audienceChanged?{audience}:{}),
      ...(contentChanged?{blocks:blocks.flatMap((block):PostBlock[]=>block.type==='media'
        ?[{type:'media',attachment:block.attachment}]
        :block.text.trim()?[{type:'text',text:block.text.trim()}]:[])}:{}),
    });
  }}>
    <div className="edit-post-heading"><div><span className="edit-post-kicker">EDITING</span><h2>Edit post</h2></div><p>Update the text, attachments, or audience for this post.</p></div>
    <PostComposerAuthor person={author} audience={<PostAudienceSelect value={audience} onChange={setAudience}/>}/>
    <div className="composer-blocks">{blocks.map((block,index)=>{
      if(block.type==='media')return <ComposerMediaRow key={block.key} name={block.attachment.name}
        media={<PostMedia attachment={block.attachment} dataSaver={dataSaver} preview/>}>
        <ComposerMediaControls name={block.attachment.name} canMoveUp={index>0} canMoveDown={index<blocks.length-1}
          onMove={direction=>move(index,direction)} onRemove={()=>setBlocks(current=>current.filter(item=>item.key!==block.key))}/>
      </ComposerMediaRow>;
      return <div className="composer-text-block" key={block.key}>
        <AutoTextarea value={block.text} label={blocks.length===1?'Post text':`Post text ${index+1}`} placeholder="Write a post…"
          autoFocus={index===0} rows={blocks.length===1?6:1} maxLength={Math.max(block.text.length,limit-(textLength-block.text.length))}
          onChange={text=>setBlocks(current=>current.map(item=>item.key===block.key?{...block,text}:item))}/>
      </div>;
    })}</div>
    <div className="composer-toolbar edit-post-toolbar">
      <div className="composer-bottom">
        <small aria-live="polite">{textLength.toLocaleString()} / {limit.toLocaleString()} characters</small>
        <button className="button primary" disabled={!valid}>Save changes<ArrowRight size={15}/></button>
      </div>
    </div>
  </form>;
}
function useDraft(key:string,initialValue='') {
  const [draft,setDraft]=useState(()=>({key,value:initialValue}));
  if(draft.key!==key)setDraft({key,value:initialValue});
  return [draft.key===key?draft.value:'',(value:string)=>setDraft({key,value})] as const;
}

export async function loader({request}:LoaderFunctionArgs) {
  const requestUrl=new URL(request.url);
  const url=normalizeRouteDataUrl(requestUrl);
  const routeRequest=url.pathname===requestUrl.pathname?request:new Request(url,request);
  if(!LOCAL_TESTING_ENABLED&&isLocalPath(url.pathname))throw new Response('Not found',{status:404});
  const parsed=parseRoute(emptyData(),{pathname:url.pathname,search:url.search,hash:''});
  const pathname=isLocalPath(url.pathname)?url.pathname.slice(LOCAL_PREFIX.length)||'/':url.pathname;
  const normalizedPath=pathname.replace(/\/+$/,'')||'/';
  if(normalizedPath==='/settings/support')return Response.json({},{status:404});
  if(parsed.page==='not-found'&&normalizedPath!=='/404')return redirect(notFoundHref({pathname:url.pathname,search:url.search}));
  if(parsed.page==='not-found'&&!isLocalPath(url.pathname))return Response.json({}, {status:404});
  if(isLocalPath(url.pathname)||parsed.page==='not-found')return Response.json({});
  const payload=await loadRouteData(routeRequest);
  if(parsed.page==='settings'&&!payload.session?.user)return redirect('/?login=1');
  return Response.json(payload,{headers:{'cache-control':'private, no-store'}});
}

export default function App() {
  const location=useLocation();
  const local=isLocalPath(location.pathname);
  const routeData=useLoaderData<typeof loader>();
  return local?<LocalGate><PublicApp key="local" local routeData={{}}/></LocalGate>:<PublicApp key="main" local={false} routeData={routeData}/>;
}

type RouteData={
  session?:any;sessionError?:{message:string;code?:string};accountState?:any;social?:any;profile?:any;profiles?:any;content?:any;notifications?:any;
  deletion?:{requestedAt:string;scheduledFor:string}|null;contentKey?:string;
};
function hydrateRouteData(current:Data,routeData:RouteData):Data{
  let next=current;
  const user=routeData.session?.user;
  if(routeData.session===null&&current.current){
    next=emptyData();
  }
  if(user){
    const existing=next.people.find(person=>person.id===user.id);
    const account:Person={id:user.id,color:'sage',...existing,name:user.name,firstName:user.firstName,lastName:user.lastName,username:user.username,bio:user.bio||'',avatarId:user.avatarId,avatarReview:user.avatarReview,verified:user.verified===true};
    const home=routeData.session.homePreferences;
    next={...next,people:existing?next.people.map(person=>person.id===account.id?account:person):[...next.people,account],current:account.id,
      privacy:routeData.session.privacy,personalizationRestricted:routeData.session.privacy?.personalizationRestricted??true,
      analyticsRestricted:routeData.session.privacy?.analyticsRestricted??true,activityRestricted:routeData.session.privacy?.activityRestricted??true,
      autoplayRestricted:routeData.session.privacy?.autoplayRestricted??false,
      preferences:{...next.preferences,[user.id]:home?.homepage==='home'||home?.homepage==='following'?home.homepage:'for-you'},
      settings:{...next.settings,[user.id]:{...next.settings?.[user.id],followingFeed:home?.followingFeed===true,
        privateAccount:user.privateAccount,allowCrawling:user.allowCrawling,allowReplies:user.allowReplies,allowMentions:user.allowMentions,postAudience:user.postAudience}}};
  }
  if(user&&routeData.accountState){
    const state=routeData.accountState.state||{},dislikes=Object.fromEntries((state.dislikes||[]).map((id:string)=>[id,[user.id]]));
    next={...next,privacy:routeData.accountState.privacy||routeData.session.privacy,
      personalizationRestricted:routeData.accountState.personalizationRestricted===true,
      analyticsRestricted:routeData.accountState.analyticsRestricted===true,
      activityRestricted:routeData.accountState.activityRestricted===true,
      autoplayRestricted:routeData.accountState.autoplayRestricted===true,
      settings:{...next.settings,[user.id]:{...next.settings?.[user.id],...(state.settings||{})}},
      preferences:{...next.preferences,[user.id]:state.homepage||next.preferences?.[user.id]||'for-you'},
      saves:{...next.saves,[user.id]:Array.isArray(state.saves)?state.saves:[]},dislikes,
      engagement:Array.isArray(state.engagement)?state.engagement:[],
      notices:[...next.notices.filter(notice=>notice.user!==user.id),...(Array.isArray(state.notices)?state.notices.map((notice:Notice)=>({...notice,user:user.id})):[])]};
  }
  if(routeData.social&&user){
    const follows={...next.follows},blocks={...next.blocks};
    for(const relation of routeData.social.follows||[])follows[relation.requester]=[...new Set([...(follows[relation.requester]||[]),relation.recipient])];
    for(const relation of routeData.social.blocks||[])blocks[relation.blocker]=[...new Set([...(blocks[relation.blocker]||[]),relation.blocked])];
    const people=new Map(next.people.map(person=>[person.id,person]));
    const followRequests=(routeData.social.requests||[]).map((request:any)=>{
      if(request.person)people.set(request.person.id,{color:'sage',...people.get(request.person.id),...request.person});
      return {requester:request.requester,recipient:request.recipient,created:request.created};
    });
    next={...next,follows,blocks,people:[...people.values()],followRequests};
  }
  const profile=routeData.profile?.profile;
  if(profile){
    const person:Person={id:profile.id,name:profile.name,firstName:profile.firstName,lastName:profile.lastName,username:profile.username,bio:profile.bio||'',avatarId:profile.avatarId,avatarReview:profile.avatarReview,color:'sage',verified:profile.verified===true,followers:profile.followers,followingCount:profile.following,postCount:profile.posts};
    next={...next,people:[...next.people.filter(item=>item.id!==person.id),person],
      settings:{...next.settings,[person.id]:{...next.settings?.[person.id],privateAccount:profile.privateAccount,allowCrawling:profile.allowCrawling,allowReplies:profile.allowReplies,allowMentions:profile.allowMentions,postAudience:profile.postAudience}}};
    if(routeData.profile.relation?.following&&user)next={...next,follows:{...next.follows,[user.id]:[...new Set([...(next.follows[user.id]||[]),person.id])]}};
  }
  if(routeData.profiles?.profiles){
    const people=new Map(next.people.map(person=>[person.id,person]));
    for(const remote of routeData.profiles.profiles)people.set(remote.id,{color:'sage',...people.get(remote.id),id:remote.id,name:remote.name,username:remote.username,bio:remote.bio||'',avatarId:remote.avatarId,verified:remote.verified===true,followers:remote.followers,followingCount:remote.following,postCount:remote.posts});
    next={...next,people:[...people.values()]};
  }
  if(routeData.content)next=mergePublicContent(next,routeData.content);
  if(routeData.notifications?.notices&&user){
    const people=new Map(next.people.map(person=>[person.id,person]));
    for(const notice of routeData.notifications.notices)if(notice.person)people.set(notice.person.id,{bio:'',color:'sage',...people.get(notice.person.id),...notice.person});
    const ids=new Set<string>(routeData.notifications.notices.map((notice:any)=>notice.id));
    next={...next,people:[...people.values()],notices:[...next.notices.filter(notice=>notice.user!==user.id||!ids.has(notice.id)),...routeData.notifications.notices]};
  }
  return next;
}

function PublicApp({local,routeData}:{local:boolean;routeData:RouteData}) {
  const navigationType=useNavigationType();
  const routerLocation=useLocation();
  const navigate=useNavigate();
  const [initial]=useState(()=>{
    if(local){try{return loadLocalData();}catch{return {data:emptyData(),warning:'Browser storage is unavailable. Local changes cannot be saved.'};}}
    if(typeof window!=='undefined'){
      try{for(const key of Object.keys(localStorage))if(key.startsWith('rebur.')&&key!==LOCAL_DATA_KEY)localStorage.removeItem(key);}catch{/* The live app does not restore browser account data. */}
    }
    return {data:local?emptyData():hydrateRouteData(emptyData(),routeData),warning:undefined};
  });
  const [data,setData,actions]=useOptimisticData(initial.data);
  const [twoStepEnabled,setTwoStepEnabled]=useState(()=>routeData.session?.user?.twoStepEnabled===true);
  const signingOut=useRef(false);
  const [termsAcceptanceRequired,setTermsAcceptanceRequired]=useState(()=>!!routeData.session?.user&&!routeData.session.user.termsAccepted);
  const [termsConsentChecked,setTermsConsentChecked]=useState(false);
  const [termsAcceptanceError,setTermsAcceptanceError]=useState('');
  const [storageError,setStorageError]=useState(initial.warning||'');
  const firstProfileRefresh=useRef(true);
  useEffect(()=>{
    if(!local||initial.warning)return;
    try{localStorage.setItem(LOCAL_DATA_KEY,JSON.stringify(data));setStorageError('');}
    catch{setStorageError('Local storage is full or unavailable. Your latest changes have not been saved.');}
  },[data,local,initial.warning]);
  const [accountStateReady,setAccountStateReady]=useState(()=>local||!!routeData.accountState);
  const route=parseRoute(data,routerLocation);
  const localRoutePath=isLocalPath(routerLocation.pathname)?routerLocation.pathname.slice(LOCAL_PREFIX.length)||'/':routerLocation.pathname;
  const isCanonicalNotFound=(localRoutePath.replace(/\/+$/,'')||'/')==='/404';
  useEffect(()=>{
    if(route.page==='not-found'&&!isCanonicalNotFound)navigate(notFoundHref({pathname:routerLocation.pathname,search:routerLocation.search,hash:routerLocation.hash}),{replace:true});
  },[route.page,isCanonicalNotFound,navigate,routerLocation.pathname,routerLocation.search,routerLocation.hash]);
  const renamingProfile=useRef<{id:string;pathname:string}|null>(null);
  useEffect(()=>{
    if(renamingProfile.current?.pathname!==routerLocation.pathname)renamingProfile.current=null;
  },[routerLocation.pathname]);
  const mediaUploadsEnabled=local||PUBLIC_MEDIA_UPLOADS_ENABLED;
  const MAX_POST_CHARS=postCharacterLimit(local);
  const draftAccount=(id:string)=>local?`local:${id}`:PUBLIC_MEDIA_UPLOADS_ENABLED?id:`text-only:${id}`;
  const clearPostDraft=(id:string)=>!local&&!PUBLIC_MEDIA_UPLOADS_ENABLED
    ?saveComposerDraft(draftAccount(id),[{id:uid(),type:'text',text:''}])
    :clearComposerDraft(draftAccount(id));
  const [query,setQuery]=useState(route.page==='search'?route.value:'');
  const [feedSearchOpen,setFeedSearchOpen]=useState(false);
  const [surpriseQuiet,setSurpriseQuiet]=useState(false);
  const [modal,setModal]=useState<Modal>(null);
  const [historyEntry,setHistoryEntry]=useState<{target:HistoryTarget;currentText:string;versions?:ContentVersion[]}|null>(null);
  const openHistory=(type:HistoryTarget['type'],id:string,currentText:string,versions?:ContentVersion[])=>setHistoryEntry({target:{type,id},currentText,versions});
  const [waitlistSession,setWaitlistSession]=useState(()=>routeData.session?.waitlisted===true);
  const [signupReferral]=useState(()=>new URLSearchParams(routerLocation.search).get('ref')||'');
  useEffect(()=>{
    if(local)return;
    const params=new URLSearchParams(window.location.search);
    if(params.get('waitlist')==='1')setModal({kind:'account',id:'waitlist'});
    else if(params.get('login')==='1'){
      setModal({kind:'account',id:'login'});
      params.delete('login');
      const search=params.toString();
      void navigate({pathname:routerLocation.pathname,search:search?`?${search}`:''},{replace:true,state:routerLocation.state});
    }
  },[local]);
  const [connectionList,setConnectionList]=useState<ConnectionList|null>(null);
  const [analyticsOpenId,setAnalyticsOpenId]=useState<string|null>(null);
  const [drawerOpen,setDrawerOpen]=useState(false);
  const [videoViewer,setVideoViewer]=useState<{items:VideoViewerItem[];startKey:string}|null>(null);
  const [holdMenu,setHoldMenu]=useState<{type:'post'|'reply'|'profile';id:string;author:string}|null>(null);
  useOverlayHistory(drawerOpen,()=>setDrawerOpen(false));
  useOverlayHistory(!!videoViewer,()=>setVideoViewer(null));
  useOverlayHistory(!!holdMenu,()=>setHoldMenu(null));
  const holdTimer=useRef<number|null>(null),holdStart=useRef<{x:number;y:number}|null>(null),holdFired=useRef(false);
  const drawerRef=useRef<HTMLElement>(null),drawerBackdropRef=useRef<HTMLDivElement>(null);
  const drawerDrag=useRef<{x:number;y:number;dx:number;time:number;active:boolean}|null>(null),drawerDragged=useRef(false);
  const closeDrawerAnimated=()=>{
    const panel=drawerRef.current,backdrop=drawerBackdropRef.current;
    if(!panel){setDrawerOpen(false);return;}
    panel.style.transition='transform .2s ease-out';panel.style.transform='translateX(-100%)';
    if(backdrop){backdrop.style.transition='opacity .2s ease-out';backdrop.style.opacity='0';}
    window.setTimeout(()=>setDrawerOpen(false),190);
  };
  const drawerPointerDown=(event:ReactPointerEvent<HTMLElement>)=>{
    if(event.pointerType==='mouse')return;
    drawerDrag.current={x:event.clientX,y:event.clientY,dx:0,time:Date.now(),active:false};drawerDragged.current=false;
  };
  const drawerPointerMove=(event:ReactPointerEvent<HTMLElement>)=>{
    const drag=drawerDrag.current,panel=drawerRef.current;
    if(!drag||!panel)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(!drag.active){
      if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){drawerDrag.current=null;return;}
      if(Math.abs(dx)<10||Math.abs(dx)<Math.abs(dy)*1.2)return;
      drag.active=true;drawerDragged.current=true;
      try{event.currentTarget.setPointerCapture(event.pointerId);}catch{/* pointer already released */}
    }
    const shift=Math.min(0,dx);drag.dx=shift;
    panel.style.transition='none';panel.style.transform=`translateX(${shift}px)`;
    if(drawerBackdropRef.current){drawerBackdropRef.current.style.transition='none';drawerBackdropRef.current.style.opacity=String(Math.max(0,1+shift/panel.offsetWidth));}
  };
  const drawerPointerEnd=()=>{
    const drag=drawerDrag.current,panel=drawerRef.current;
    drawerDrag.current=null;
    if(!drag?.active||!panel)return;
    const quickFlick=drag.dx<-40&&Date.now()-drag.time<260;
    if(drag.dx<-panel.offsetWidth*0.3||quickFlick){closeDrawerAnimated();return;}
    panel.style.transition='transform .18s ease-out';panel.style.transform='';
    if(drawerBackdropRef.current){drawerBackdropRef.current.style.transition='opacity .18s ease-out';drawerBackdropRef.current.style.opacity='';}
  };
  const [toast,setToast]=useState('');
  const [actionErrors,setActionErrors]=useState<{id:string;message:string;retry?:()=>void;target?:string}[]>([]);
  const failed=(error:Error,retry?:()=>void,target?:string)=>setActionErrors(current=>[...current.filter(item=>!target||item.target!==target),{id:uid(),message:error.message,retry,target}]);
  useEffect(()=>{setActionErrors([]);},[data.current]);
  const [composing,setComposing]=useState(false);
  const [composeAfterAccount,setComposeAfterAccount]=useState(false);
  const [publishing,setPublishing]=useState(false);
  const [submittedPostIds,setSubmittedPostIds]=useState<string[]>([]);
  useEffect(()=>setSubmittedPostIds([]),[data.current]);
  const submissionRetries=useRef(new Map<string,()=>void>());
  useEffect(()=>{submissionRetries.current.clear();setPublishing(false);},[data.current]);
  const mediaInput=useRef<HTMLInputElement>(null);
  const cameraInput=useRef<HTMLInputElement>(null);
  const [postBody,setPostBody]=useDraft('rebur.post-content');
  const [draftBlocks,setDraftBlocks]=useState<DraftBlock[]>(()=>[{id:uid(),type:'text',text:postBody}]);
  const draftBlocksRef=useRef(draftBlocks);draftBlocksRef.current=draftBlocks;
  const [draftAudience,setDraftAudience]=useState<{accountId:string;value:PostAudience}|null>(null);
  const draftAudienceRef=useRef(draftAudience);draftAudienceRef.current=draftAudience;
  const draftStorageReady=useRef<string|null>(null);
  const draftUploadTasks=useRef(new Map<string,Promise<string>>());
  const caretRef=useRef<{id:string;pos:number}|null>(null);
  const [focusBlock,setFocusBlock]=useState<string|null>(null);
  const [repliesPostId,setRepliesPostId]=useState<string|null>(null);
  const [replyDraft,setReplyDraft]=useDraft(`rebur.reply-draft.${repliesPostId||(route.page==='post'?route.value:'none')}`);
  const [replyParent,setReplyParent]=useState<string|null|undefined>();
  const [repliesOpen,setRepliesOpen]=useState(false);
  const [repliesAnchor,setRepliesAnchor]=useState<'post'|'replies'>('replies');
  const [replyNav,setReplyNav]=useState<{stack:string[];depth:number}>({stack:[],depth:0});
  const [repliesHistory,setRepliesHistory]=useState<ReplyConversationHistory[]>([]);
  const repliesSwitchRequest=useRef<AbortController|null>(null);
  useEffect(()=>()=>repliesSwitchRequest.current?.abort(),[]);
  const replyScrollPositions=useRef(new Map<string,number>());
  const resetReplyNav=()=>{replyScrollPositions.current.clear();setReplyNav({stack:[],depth:0});};
  const [ai,setAi]=useState(false);
  const replyRef=useRef<HTMLTextAreaElement>(null);
  const preferences=getSettings(data);
  const me=data.people.find(p=>p.id===data.current);
  const audienceOverride=draftAudience?.accountId===me?.id?draftAudience?.value:undefined;
  const postAudience=audienceOverride??preferences.postAudience??'everyone';
  useEffect(()=>{
    if(!me?.id||draftStorageReady.current===me.id)return;
    let cancelled=false;
    const owner=me.id;
    draftStorageReady.current=null;
    void loadComposerDraft(draftAccount(owner))
      .then(saved=>saved||(local?null:loadComposerDraft(mediaUploadsEnabled?'text-only:'+owner:owner)))
      .then(saved=>{
        if(cancelled)return;
        draftStorageReady.current=owner;
        const restored=saved?.blocks||[];
        const blocks=mediaUploadsEnabled?restored:restored.filter(block=>block.type==='text');
        setDraftBlocks(blocks.length?normalizeDraft(blocks):[{id:uid(),type:'text',text:''}]);
        setPostBody(blocks.flatMap(block=>block.type==='text'&&block.text?[block.text]:[]).join('\n'));
        setDraftAudience(saved?.audience?{accountId:owner,value:saved.audience}:null);
      }).catch(()=>{
        if(cancelled)return;
        draftStorageReady.current=owner;
        setStorageError('Your post draft could not be restored from this device.');
      });
    return()=>{cancelled=true;};
  },[me?.id]);
  useEffect(()=>{
    if(!me?.id||draftStorageReady.current!==me.id)return;
    const owner=me.id;
    const audience=audienceOverride??(draftBlocks.some(block=>block.type==='media'||block.text.trim())?postAudience:undefined);
    const timer=window.setTimeout(()=>saveComposerDraft(draftAccount(owner),draftBlocks,audience)
      .catch(()=>setStorageError('Your post draft could not be saved on this device.')),300);
    return()=>window.clearTimeout(timer);
  },[me?.id,draftBlocks,audienceOverride,postAudience]);
  const selectPostAudience=(audience:PostAudience)=>{
    if(!me)return;
    const selection={accountId:me.id,value:audience};
    draftAudienceRef.current=selection;
    setDraftAudience(selection);
    void saveComposerDraft(draftAccount(me.id),draftBlocks,audience)
      .catch(()=>setStorageError('Your draft audience could not be saved on this device.'));
  };
  const ensureDraftUpload=(block:UploadBlock,signal?:AbortSignal,owner=me?.id):Promise<string>=>{
    if(!mediaUploadsEnabled||local)return Promise.reject(new Error('Public media uploads are paused.'));
    const checkOwner=()=>{signal?.throwIfAborted();if(!owner||actions.getSnapshot().current!==owner)throw new DOMException('Account changed.','AbortError');};
    const uploadFetch:typeof fetch=(path,init)=>{checkOwner();return fetch(path,{...init,signal});};
    checkOwner();
    const existing=draftUploadTasks.current.get(block.id);if(existing)return existing;
    const task=(async()=>{let uploadId=block.uploadId||'';if(!uploadId){const file=block.file;if(!file)throw new Error('This attachment has no saved upload ID or local file; it was not submitted.');const response=await uploadFetch('/api/media/uploads',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({contentType:file.type,byteSize:file.size})});const started=await response.json().catch(()=>({}));if(!response.ok)throw new Error(started.error||'Could not start a media upload.');checkOwner();uploadId=started.uploadId;block.uploadId=uploadId;const savedBlocks=draftBlocksRef.current.map(item=>item.type==='media'&&item.id===block.id?{...item,uploadId}:item);if(savedBlocks.some(item=>item.id===block.id)){draftBlocksRef.current=savedBlocks;setDraftBlocks(savedBlocks);const selection=draftAudienceRef.current;const audience=selection?.accountId===owner?selection?.value:undefined;await saveComposerDraft(draftAccount(owner!),savedBlocks,audience??getSettings(actions.getSnapshot(),owner).postAudience);}}
      const statusResponse=await uploadFetch('/api/media/uploads/'+uploadId,{credentials:'same-origin'});const status=await statusResponse.json().catch(()=>({}));if(!statusResponse.ok)throw new Error(status.error||'Could not check the saved upload.');
      if(status.state==='requested'){const resumed=await uploadFetch('/api/media/uploads/'+uploadId+'/resume',{method:'POST',credentials:'same-origin'});const grant=await resumed.json().catch(()=>({}));if(!resumed.ok)throw new Error(grant.error||'Could not resume the saved upload.');if(grant.state==='requested'){const file=block.file;if(!file)throw new Error('This attachment still needs its original file to finish uploading; the complete post was not submitted.');const sent=await uploadFetch(grant.uploadUrl,{method:'PUT',headers:grant.requiredHeaders,body:file});if(!sent.ok)throw new Error('Could not upload media to private storage.');const completed=await uploadFetch('/api/media/uploads/complete',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({uploadId})});const result=await completed.json().catch(()=>({}));if(!completed.ok)throw new Error(result.error||'Could not finish the media upload.');}}
      return uploadId;
    })();draftUploadTasks.current.set(block.id,task);task.finally(()=>{if(draftUploadTasks.current.get(block.id)===task)draftUploadTasks.current.delete(block.id);}).catch(()=>undefined);return task;
  };
  useEffect(()=>{if(!mediaUploadsEnabled||!me?.id||!isPublicServer()||draftStorageReady.current!==me.id)return;const limitError=draftMediaLimitError(draftBlocks);if(limitError){setToast(limitError);return;}for(const block of draftBlocks)if(block.type==='media')void ensureDraftUpload(block).catch(error=>setToast(error instanceof Error?error.message:'Could not resume the saved media upload.'));},[me?.id,draftBlocks]);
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
  useEffect(()=>{
    if(local)return;
    setData(current=>hydrateRouteData(current,routeData));
    setWaitlistSession(routeData.session?.waitlisted===true);
    if(routeData.session?.user){
      setTwoStepEnabled(routeData.session.user.twoStepEnabled===true);
      setTermsAcceptanceRequired(routeData.session.user.termsAccepted!==true);
      setTermsConsentChecked(false);
    }
    if(routeData.sessionError)setToast(routeData.sessionError.message);
    setAccountStateReady(!!routeData.accountState);
  },[routeData,local]);
  useEffect(()=>{
    if(firstProfileRefresh.current){firstProfileRefresh.current=false;return;}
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
  const person=(id:string)=>data.people.find(p=>p.id===id);
  const latestData=useRef(data);
  latestData.current=data;
  const visibleRows=useMemo(()=>filterMutedContent(data,preferences.mutedWords),[data.posts,data.replies,data.current,data.follows,data.blocks,data.settings,preferences.mutedWords]);
  const visibleContentData={...data,posts:visibleRows.posts,replies:visibleRows.replies};
  const routeHref=(target:Route)=>resolveRoute(latestData.current,target,local?LOCAL_PREFIX:'');
  const blocked=me?data.blocks[me.id]||[]:[];
  const notices=data.notices.filter(n=>n.user===me?.id&&!blocked.includes(n.actor));
  const unread=notices.filter(n=>!n.read).length;
  const profile=data.people.find(p=>p.username===route.value.toLowerCase().replace(/^@/,''))||
    (renamingProfile.current?.pathname===routerLocation.pathname&&renamingProfile.current.id===me?.id?me:undefined);
  const searchTurnstileMountRef=useRef<HTMLDivElement>(null);
  const discovery=useDiscovery({page:route.page,query:route.value,viewer:data.current,authorId:route.page==='profile'?profile?.id:undefined,initialPayload:routeData.content,initialKey:routeData.contentKey,readRevision:actions.getRevision,onContent:payload=>setData(current=>mergePublicContent(current,payload)),turnstileMountRef:searchTurnstileMountRef});
  const searchPostCandidates=useMemo(()=>route.page==='search'&&discovery.ids?visibleRows.posts.filter(post=>discovery.ids!.includes(post.id)||post.delivery||submittedPostIds.includes(post.id)):visibleRows.posts,[visibleRows.posts,route.page,discovery.ids,submittedPostIds]);
  const searchData={...data,posts:searchPostCandidates,replies:visibleRows.replies};
  const searchIndex=useMemo(()=>buildConversationIndex(searchData),[searchData.posts,searchData.replies,searchData.blocks,searchData.current]);
  // Keep telemetry from moving results while someone is reading the list.
  const results=useMemo(()=>searchConversations(searchData,route.value,searchIndex),[routerLocation.key,data.current,route.value,searchIndex,data.likes,data.dislikes,data.saves,data.blocks,data.reposts,data.replies,data.settings]);
  const resultCount=route.value.startsWith('@')?data.people.filter(p=>p.username.includes(route.value.slice(1).toLowerCase())&&!blocked.includes(p.id)).length:results.length;
  const rawPost=route.page==='post'?data.posts.find(item=>item.id===route.value||item.shortId===route.value):undefined;
  const post=route.page==='post'?visibleContentData.posts.find(item=>item.id===route.value||item.shortId===route.value):undefined;
  const canonicalPostUrl=post&&!local?routeHref({page:'post',value:post.id}):null;
  const repliesPost=repliesPostId?visibleContentData.posts.find(p=>p.id===repliesPostId):route.page==='post'?post:undefined;
  const privateAppRoute=['search','for-you','following','notifications','analytics','settings','help'].includes(route.page);
  const publicContentRoute=['profile','post'].includes(route.page);
  const nonIndexablePublicInfoRoute=['terms','privacy','guidelines'].includes(route.page);
  const contentDirective=indexingDirective(data,route.page==='profile'?profile?.id:rawPost?.author,rawPost);
  const robots=local||privateAppRoute||nonIndexablePublicInfoRoute||route.page==='not-found'?'noindex, nofollow, noimageindex, noai, noimageai':publicContentRoute?(contentDirective?`${contentDirective}, noai, noimageai`:'noai, noimageai'):'noai, noimageai';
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
  const feedCandidates=useMemo(()=>discovery.ids&&route.page!=='search'?visibleRows.posts.filter(post=>discovery.ids!.includes(post.id)||post.delivery||submittedPostIds.includes(post.id)):visibleRows.posts,[visibleRows.posts,discovery.ids,route.page,submittedPostIds]);
  const feedData={...data,posts:feedCandidates,replies:visibleRows.replies};
  const followingPosts=useMemo(()=>feedEntries(feedData,true),[feedCandidates,data.follows,data.blocks,data.current]);
  const forYouPosts=useMemo(()=>personalizedFeed(feedData).map(post=>({post,created:post.created})),[routerLocation.key,data.current,data.personalizationRestricted,data.activityRestricted,feedCandidates,data.likes,data.dislikes,data.saves,data.follows,data.blocks,data.reposts,data.replies,data.settings]);
  const listContext=route.page==='search'&&!route.value.startsWith('@')?searchContext(route.value):route.page==='for-you'?'feed':route.page==='following'?'following':null;
  const rankedPosts=route.page==='search'?results:(route.page==='following'?followingPosts:forYouPosts).map(e=>e.post);
  const clickedPlacement=useRef<{post:string;context:string;position:number}|null>(null);
  const entry=(routerLocation.state as {entry?:EntryContext}|null)?.entry;
  useEngagement({viewer,context:data.activityRestricted?null:listContext,locationKey:routerLocation.key,listKey:rankedPosts.map(p=>p.id).join('|'),postId:data.activityRestricted?null:visiblePostId,readingMs:post?readingThresholdMs(post,data.posts.find(p=>p.id===post.quotedPost&&!blocked.includes(p.author))):15000,entry,setData});

  useEffect(()=>{
    const media=window.matchMedia('(prefers-color-scheme: dark)');
    const apply=()=>{const theme=preferences.theme==='system'?(media.matches?'dark':'light'):preferences.theme;document.documentElement.dataset.theme=theme;document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='dark'?'#171717':'#ffffff');};
    apply();media.addEventListener('change',apply);
    document.documentElement.dataset.readingSize=preferences.readingSize;
    document.documentElement.dataset.reducedMotion=String(preferences.reducedMotion);
    return()=>media.removeEventListener('change',apply);
  },[preferences.theme,preferences.readingSize,preferences.reducedMotion]);
  useEffect(()=>{
    if(routeData.accountState){setAccountStateReady(true);return;}
    if(!isPublicServer()||!data.current||termsAcceptanceRequired){setAccountStateReady(false);return;}
    let cancelled=false;setAccountStateReady(false);
    fetch('/api/account/state',{credentials:'same-origin'}).then(async response=>{const payload=response.ok?await response.json():null;if(!response.ok)throw new Error('Could not load account preferences.');if(cancelled||!payload)return;const state=payload.state||{};setData(current=>{if(current.current!==data.current)return current;const user=data.current!,previous=current.notices.filter(item=>item.user!==user),noticeRows=Array.isArray(state.notices)?state.notices.map((item:Notice)=>({...item,user})):[],dislikes=Object.fromEntries((state.dislikes||[]).map((id:string)=>[id,[user]])),reposts=isPublicServer()?[]:(Array.isArray(state.reposts)?state.reposts.filter((item:any)=>typeof item?.id==='string').map((item:any)=>({...item,user})):[]);return {...current,privacy:payload.privacy,personalizationRestricted:payload.personalizationRestricted===true,analyticsRestricted:payload.analyticsRestricted===true,activityRestricted:payload.activityRestricted===true,autoplayRestricted:payload.autoplayRestricted===true,settings:{...current.settings,[user]:{...current.settings?.[user],...(state.settings||{})}},preferences:{...current.preferences,[user]:state.homepage||homepagePreference(current,user)},saves:{...current.saves,[user]:Array.isArray(state.saves)?state.saves:[]},dislikes,engagement:Array.isArray(state.engagement)?state.engagement:[],notices:[...previous,...noticeRows],reposts};});setAccountStateReady(true);}).catch(()=>{if(!cancelled){setStorageError('Could not load account data from Rebur. Your changes will not be saved until the connection is restored.');setAccountStateReady(false);}});
    return()=>{cancelled=true;};
  },[data.current,termsAcceptanceRequired,routeData.accountState]);
  useEffect(()=>{
    if(!isPublicServer()||!data.current||!accountStateReady||data.privacy?.locationKnown)return;
    const owner=data.current,controller=new AbortController();
    const timer=window.setInterval(()=>{void fetch('/api/account/privacy',{credentials:'same-origin',signal:controller.signal}).then(async response=>{
      if(!response.ok)return;const privacy=await response.json();
      if(!controller.signal.aborted&&privacy.locationKnown)setData(current=>current.current===owner?{...current,privacy,personalizationRestricted:privacy.personalizationRestricted,analyticsRestricted:privacy.analyticsRestricted,activityRestricted:privacy.activityRestricted,autoplayRestricted:privacy.autoplayRestricted,engagement:privacy.activityRestricted?[]:current.engagement}:current);
    }).catch(()=>undefined);},10_000);
    return()=>{controller.abort();window.clearInterval(timer);};
  },[data.current,accountStateReady,data.privacy?.locationKnown]);
  useEffect(()=>{
    if(!isPublicServer()||!data.current)return;
    let cancelled=false;
    const load=()=>{const revision=actions.getRevision();return fetch('/api/notifications?limit=100',{credentials:'same-origin'})
      .then(response=>response.ok?response.json():null)
      .then(payload=>{
        if(cancelled||!payload?.notices||actions.getRevision()!==revision)return;
        setData(current=>{
          const user=current.current;if(!user)return current;
          const remoteIds=new Set<string>(payload.notices.map((notice:{id:string})=>notice.id));
          const people=new Map(current.people.map(person=>[person.id,person]));
          for(const notice of payload.notices)if(notice.person)people.set(notice.person.id,{...notice.person,bio:people.get(notice.person.id)?.bio||'',color:'sage'});
          const notices:Notice[]=payload.notices.map((notice:any)=>({...notice,user}));
          return {...current,people:[...people.values()],notices:[...current.notices.filter(notice=>notice.user!==user||!remoteIds.has(notice.id)),...notices]};
        });
      }).catch(()=>undefined);};
    if(!routeData.notifications)void load();const timer=window.setInterval(()=>void load(),60_000);
    return()=>{cancelled=true;window.clearInterval(timer);};
  },[data.current,routeData.notifications]);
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
    const persistedSettings={...settings,...(data.autoplayRestricted?{autoplayVideos:data.settings?.[account]?.autoplayVideos}:{}),...(data.personalizationRestricted?{personalizeInterests:data.settings?.[account]?.personalizeInterests??true}:{})};
    const safeSettings=Object.fromEntries(Object.entries(persistedSettings).filter(([key])=>!['privateAccount','allowCrawling','allowReplies','allowMentions','postAudience'].includes(key)));
    const state={settings:safeSettings,homepage:homepagePreference(data,account),saves:data.saves[account]||[],dislikes:Object.entries(data.dislikes||{}).filter(([,users])=>users.includes(account)).map(([id])=>id),engagement:(data.engagement||[]).filter(event=>event.viewer===`person:${account}`).slice(-2000),notices:data.notices.filter(item=>item.user===account&&/^[0-9a-f-]{36}$/i.test(item.post)),reposts:[]};
    accountStateWriter.current.update(JSON.stringify(state));
  },[data,accountStateReady,termsAcceptanceRequired]);
  useEffect(()=>{
    const next=parseRoute(latestData.current,routerLocation);
    const current=`${routerLocation.pathname}${routerLocation.search}${routerLocation.hash}`;
    const needsCanonicalUrl=routerLocation.pathname==='/following'||routerLocation.hash||routerLocation.pathname.startsWith('/profile/')||next.page==='post';
    const canonical=needsCanonicalUrl?routeHref(next):current;
    if(current!==canonical)void navigate(canonical,{replace:true,state:routerLocation.state});
  },[routerLocation,data.posts,data.people,navigate]);
  const openedReplyLocation=useRef<string|null>(null);
  useEffect(()=>{
    if(navigationType==='REPLACE'&&routerLocation.state?.reburPreserveSearch)return;
    openedReplyLocation.current=null;repliesSwitchRequest.current?.abort();setRepliesHistory([]);
    setConnectionList(null);setComposing(false);setReplyParent(undefined);setRepliesOpen(false);setRepliesPostId(null);
    resetReplyNav();setFeedSearchOpen(false);if(navigationType!=='POP')window.scrollTo(0,0);
  },[routerLocation.key,navigationType]);
  useEffect(()=>{
    const replyId=route.replyId||(routerLocation.state as {replyId?:string}|null)?.replyId;
    if(route.page!=='post'||!post||!replyId||openedReplyLocation.current===routerLocation.key)return;
    const reply=visibleContentData.replies.find(reply=>(reply.id===replyId||reply.shortId===replyId)&&reply.post===post.id&&!blocked.includes(reply.author));
    if(!reply)return;
    openedReplyLocation.current=routerLocation.key;setReplyNav({stack:[reply.id],depth:1});
  },[routerLocation.key,routerLocation.state,route.page,route.replyId,post,visibleContentData.replies]);
  useEffect(()=>{setQuery(route.page==='search'?route.value:'');},[route.page,route.value]);
  // On the post page, keep ?r= in the address bar pointed at the reply being viewed (and drop it at the post itself).
  const syncedReplyNav=useRef(replyNav);
  useEffect(()=>{
    if(syncedReplyNav.current===replyNav)return;
    syncedReplyNav.current=replyNav;
    if(route.page!=='post'||!post||repliesOpen)return;
    const topId=replyNav.depth?replyNav.stack[replyNav.depth-1]:undefined;
    const url=new URL(window.location.href);
    if(topId){const reply=visibleContentData.replies.find(entry=>entry.id===topId);url.searchParams.set('r',reply?.shortId||topId);}
    else url.searchParams.delete('r');
    if(url.href!==window.location.href)window.history.replaceState(window.history.state,'',url);
  },[replyNav]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),4000);return()=>clearTimeout(timer);},[toast]);
  useEffect(()=>{if(!surpriseQuiet)return;const timer=setTimeout(()=>setSurpriseQuiet(false),5000);return()=>clearTimeout(timer);},[surpriseQuiet]);
  useEffect(()=>{document.title=route.page==='post'&&post?`${excerptOf(post)} — Rebur`:route.page==='search'?`${route.value} — Rebur`:route.page==='settings'?'Settings — Rebur':route.page==='terms'?'Terms of Service — Rebur':route.page==='privacy'?'Privacy Policy — Rebur':route.page==='guidelines'?'Community Guidelines — Rebur':route.page==='help'?'Help center — Rebur':'Rebur';},[route,post]);
  const noteClick=(id:string):EntryContext|undefined=>{
    if(!listContext)return;
    const placement=clickedPlacement.current?.post===id?clickedPlacement.current:null;
    const position=placement?.position??rankedPosts.findIndex(p=>p.id===id);
    if(position<0)return;
    const entry={context:placement?.context||listContext,position},at=Date.now();
    setData(d=>recordEngagement(recordEngagement(d,{post:id,viewer,...entry,kind:'impression',at}),{post:id,viewer,...entry,kind:'click',at}));
    return entry;
  };
  const preserveGuestSearch=async()=>{
    const href=guestSearchHref(latestData.current,routerLocation);
    if(href)await navigate(href,{
      replace:true,
      preventScrollReset:true,
      state:{...routerLocation.state,reburPreserveSearch:true},
    });
  };
  const go=async(page:string,value='',username?:string,trackClick=true,replyId?:string)=>{
    repliesSwitchRequest.current?.abort();
    const followProfile=page==='post'&&value.startsWith('profile:')?person(value.slice('profile:'.length)):undefined;
    const destinationPage=followProfile?'profile':page;
    const destinationValue=followProfile?.username||value;
    const target=routeHref({page:destinationPage,value:destinationValue,username,replyId});
    const entry=destinationPage==='post'&&trackClick?noteClick(destinationValue):undefined;
    const current=`${routerLocation.pathname}${routerLocation.search}${routerLocation.hash}`;
    const state={reburCanGoBack:true,entry,replyId};
    if(current!==target){
      if(guestSearchHref(latestData.current,routerLocation))await preserveGuestSearch();
      await navigate(target,{state});
    }
    setDrawerOpen(false);setVideoViewer(null);setComposing(false);setReplyParent(undefined);setRepliesOpen(false);setRepliesPostId(null);
    resetReplyNav();setFeedSearchOpen(false);
  };
  const backState=routerLocation.state as {reburCanGoBack?:boolean;settingsParent?:string}|null;
  const canGoBack=!!backState?.reburCanGoBack&&window.history.state?.idx>0;
  const settingsSection=route.page==='settings'&&!!route.value;
  const back=()=>{
    if(canGoBack)void navigate(-1);
    else if(settingsSection)void navigate(routeHref({page:'settings',value:''}),{replace:true,state:{...backState,settingsParent:undefined}});
    else void navigate(routeHref({page:defaultTab(data),value:''}),{replace:true});
  };
  // If the visitor landed here from another site (or from nowhere), put our home underneath the landing page so
  // the browser Back button stays on this domain instead of leaving for a random website.
  useEffect(()=>{
    const state=window.history.state as {idx?:number;usr?:unknown;key?:string;reburSeeded?:boolean}|null;
    if(!state||state.idx!==0||state.reburSeeded)return;
    let internalReferrer=false;
    try{internalReferrer=!!document.referrer&&new URL(document.referrer).origin===window.location.origin;}catch{/* unreadable referrer counts as external */}
    if(internalReferrer)return;
    const here=window.location.pathname+window.location.search+window.location.hash;
    const home=routeHref({page:defaultTab(data),value:''});
    if(here===home||window.location.pathname==='/'||['home','for-you','following'].includes(route.page))return;
    try{
      window.history.replaceState({usr:null,key:'seed',idx:0,reburSeeded:true},'',home);
      window.history.pushState({...state,reburSeeded:true},'',here);
    }catch{/* history is unavailable; leave navigation untouched */}
  },[]);
  const openSettingsSection=(value:string)=>{
    if(!value){back();return;}
    void navigate(routeHref({page:'settings',value}),{state:{...routerLocation.state,reburCanGoBack:true,settingsParent:routeHref({page:'settings',value:''})}});
  };
  const saveProfile=async(details:ProfileDetails,avatarId?:string|null,upload?:(signal?:AbortSignal)=>Promise<string>)=>{
    if(!me)return;
    const {name:rawName,username,bio}=details;
    const name=rawName.trim();
    const changingUsername=username!==me.username;
    const close=()=>setModal(current=>current?.kind==='editProfile'?null:current);
    const ownProfileOpen=()=>route.page==='profile'&&route.value.toLowerCase()===me.username&&
      window.location.pathname===routerLocation.pathname;
    const updateProfileUrl=()=>{
      if(changingUsername&&ownProfileOpen()){
        void navigate(routeHref({page:'profile',value:username}),{replace:true,state:routerLocation.state});
      }
    };
    const update=(current:Data,patch:Partial<Person>)=>({
      ...current,people:current.people.map(person=>person.id===me.id?{...person,...patch}:person),
    });
    if(!local){
      const apply=(current:Data)=>update(current,{name,firstName:null,lastName:null,bio,...(avatarId===null?{avatarId:null,avatarReview:null}:{})});
      const attempt=()=>actions.run({key:`profile:${me.id}`,apply,
        send:async signal=>{
          const photo=upload?await upload(signal):avatarId;
          signal.throwIfAborted();
          return actionRequest(fetch,'/api/profile',{method:'PATCH',body:JSON.stringify({
            name,bio,...(changingUsername?{username}:{}),avatarId:photo,
          })},signal);
        },
        commit:(current,{profile})=>update(current,{
          name:profile.name,firstName:profile.firstName,lastName:profile.lastName,username:profile.username,bio:profile.bio,
          avatarId:profile.avatarId,avatarReview:profile.avatarReview,
        }),
        success:({profile})=>{
          updateProfileUrl();
          if(profile.avatarReview==='pending'&&(avatarId||upload))setToast('Profile saved. Your new photo is awaiting review.');
        },
        failure:changingUsername?undefined:error=>failed(error,attempt),
      });
      if(changingUsername){
        if(ownProfileOpen())renamingProfile.current={id:me.id,pathname:routerLocation.pathname};
        const saved=await attempt();
        if(!saved.ok){renamingProfile.current=null;throw saved.error;}
        close();
      }else{
        close();
        void attempt();
      }
      return;
    }
    if(latestData.current.people.some(person=>person.id!==me.id&&person.username.toLowerCase()===username)){
      throw new Error('That username is already in use.');
    }
    const lastUsernameChange=latestData.current.people.find(person=>person.id===me.id)?.usernameChangedAt;
    if(changingUsername&&lastUsernameChange&&Date.now()-lastUsernameChange<14*24*60*60*1000){
      throw new Error('You can change your username once every 14 days.');
    }
    if(initial.warning)throw new Error(initial.warning);
    if(upload)avatarId=await upload();
    const saveLocal=(current:Data)=>update(current,{
      ...details,name,firstName:null,lastName:null,...(changingUsername?{usernameChangedAt:Date.now()}:{}),...(avatarId===undefined?{}:{avatarId,avatarReview:null}),
    });
    localStorage.setItem(LOCAL_DATA_KEY,JSON.stringify(saveLocal(latestData.current)));
    if(changingUsername&&ownProfileOpen())renamingProfile.current={id:me.id,pathname:routerLocation.pathname};
    setData(saveLocal);
    if(avatarId!==undefined&&me.avatarId?.startsWith('local-')&&me.avatarId!==avatarId)
      void removeLocalMedia(me.avatarId).catch(()=>{});
    updateProfileUrl();
    close();
    setToast('Profile updated.');
  };
  const setHomepage=(value:string)=>{if(!me||(value!=='home'&&value!=='for-you'))return;setData(d=>({...d,preferences:{...d.preferences,[me.id]:value}}));};
  const finishSignIn=async(account:Person,twoStep?:boolean,postAudience?:PostAudience)=>{
    if(guestSearchHref(latestData.current,routerLocation))await preserveGuestSearch();
    setWaitlistSession(false);
    setTwoStepEnabled(!!twoStep);
    setData(current=>({
      ...current,
      people:[...current.people.filter(person=>person.id!==account.id),account],
      current:account.id,
      privacy:undefined,
      personalizationRestricted:!local,
      analyticsRestricted:!local,
      activityRestricted:!local,
      autoplayRestricted:false,
      engagement:local?current.engagement:[],
      ...(postAudience?{settings:{...current.settings,[account.id]:{...current.settings?.[account.id],postAudience}}}:{}),
    }));
    setModal(null);
    if(composeAfterAccount){
      setComposing(true);
      setComposeAfterAccount(false);
    }
  };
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
      anchor.href=url;anchor.download=`rebur-${local?'local':'account'}-export-${new Date().toISOString().slice(0,10)}.${local?'json':'zip'}`;anchor.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);setToast(local?'Your local test data export is ready.':'Your account export is ready.');
    }catch(error){setToast(error instanceof Error?error.message:'Could not export your data.');}
  };
  const needAccount=()=>{if(me)return true;setModal({kind:'account',id:waitlistSession?'waitlist':undefined});return false;};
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
  const saveEditedReply=(id:string,text:string)=>{
    if(!mentionsAllowed(text))return;
    const reply=data.replies.find(item=>item.id===id&&item.author===me?.id);
    if(!reply)return;
    if(text===reply.text){setModal(null);return;}
    const previousVersion:ContentVersion={text:reply.text,savedAt:Date.now()};
    const apply=(current:Data):Data=>({...current,replies:current.replies.map(item=>item.id===id?{...item,text,edited:true,history:[...(item.history||[]),previousVersion]}:item)});
    if(isPublicServer()&&reply.serverBacked){
      const attempt=()=>void actions.run({key:`reply:${id}`,apply,
        send:signal=>actionRequest(fetch,`/api/replies/${id}`,{method:'PATCH',body:JSON.stringify({text})},signal),
        commit:(current,result)=>result.status==='published'?apply(current):{...current,replies:current.replies.filter(item=>item.id!==id)},
        success:result=>{if(result.status!=='published')setToast(result.message||'Your update is awaiting review.');},failure:error=>failed(error,attempt)});
      setModal(null);attempt();return;
    }
    setData(current=>{
      const updated=apply(current);
      return {...updated,notices:[...updated.notices,...newlyMentionedNotices(updated,text,reply.text,reply.post)]};
    });
    setModal(null);setToast('Changes saved.');
  };
  const saveEditedPost=(post:Post,{audience,blocks}:PostEdit)=>{
    // Only real content changes count as an edit; an audience change alone never marks a post edited.
    const content=blocks&&postContentSignature(blocks)!==postContentSignature(initialPostBlocks(post))?blocksSummary(blocks):undefined;
    if(content&&content.text!==post.text&&!mentionsAllowed(content.text))return;
    const previousVersion:ContentVersion|undefined=content&&content.text!==post.text?{text:post.text,savedAt:Date.now()}:undefined;
    const apply=(current:Data):Data=>({...current,posts:current.posts.map(item=>item.id===post.id?{
      ...item,...(audience?{audience}:{}),...(content?{...content,blocks,edited:true,...(previousVersion?{history:[...(item.history||[]),previousVersion]}:{})}:{}),
    }:item)});
    if(isPublicServer()&&post.serverBacked){
      const contentBlocks=blocks?.map(block=>block.type==='text'?block:{type:'media',mediaId:block.attachment.id});
      const body={...(audience?{audience}:{}),...(content?{text:content.text,contentBlocks}:{})};
      const attempt=()=>void actions.run({key:`post:${post.id}`,apply,
        send:signal=>actionRequest(fetch,`/api/posts/${post.id}`,{method:'PATCH',body:JSON.stringify(body)},signal),
        commit:(current,result)=>result.post?.status==='published'?apply(current):{...current,posts:current.posts.filter(item=>item.id!==post.id)},
        success:result=>{if(result.post?.status!=='published')setToast(result.message||'Your update is awaiting review.');},failure:error=>failed(error,attempt)});
      setModal(null);attempt();return;
    }
    setData(current=>{
      const updated=apply(current);
      return content?{...updated,notices:[...updated.notices,...newlyMentionedNotices(updated,content.text,post.text,post.id)]}:updated;
    });
    if(content){
      const retained=new Set(content.attachments.map(attachment=>attachment.id));
      void Promise.allSettled(attachmentsOf(post).filter(attachment=>!retained.has(attachment.id)).map(attachment=>removeMedia(attachment.id)));
    }
    setModal(null);setToast('Changes saved.');
  };
  const deleteOwnPost=(id:string)=>{
    const post=actions.getSnapshot().posts.find(item=>item.id===id&&item.author===me?.id);if(!post||post.delivery==='failed')return;
    const apply=(current:Data)=>removePost(current,id);
    if(post.serverBacked&&isPublicServer())void actions.run({key:`post:${id}`,apply,send:signal=>actionRequest(fetch,`/api/posts/${id}`,{method:'DELETE'},signal),failure:error=>failed(error)});
    else{if(post.attachments?.length)void Promise.allSettled(attachmentsOf(post).map(attachment=>removeMedia(attachment.id)));setData(apply);}
    setModal(null);
    if(route.page==='post'&&route.value===id){if(window.history.state?.idx>0)back();else if(me)go('profile',me.username);}
  };
  const deleteOwnReply=(id:string)=>{
    const reply=actions.getSnapshot().replies.find(item=>item.id===id&&item.author===me?.id);if(!reply||reply.delivery==='failed')return;
    const apply=(current:Data)=>deleteReply(current,id);
    if(reply.serverBacked&&isPublicServer())void actions.run({key:`reply:${id}`,apply,send:signal=>actionRequest(fetch,`/api/replies/${id}`,{method:'DELETE'},signal),failure:error=>failed(error)});
    else setData(apply);
    setModal(null);
  };
  const search=(e?:FormEvent,text=query)=>{e?.preventDefault();if(text.trim()){setSurpriseQuiet(false);go('search',text.trim());}};
  const surprise=()=>{const choices=surpriseCandidates(data,query);const choice=chooseSurpriseCandidate(data,choices);if(choice){setSurpriseQuiet(false);go('search',choice);}else setSurpriseQuiet(true);};
  const remoteFeedback=(kind:'post'|'reply',id:string,direction:'like'|'dislike')=>{
    if(!needAccount()||!me)return;
    const snapshot=actions.getSnapshot(),item=(kind==='post'?snapshot.posts:snapshot.replies).find(item=>item.id===id);
    if(!item?.serverBacked||!isPublicServer())return false;
    const liked=direction==='like'?!item.serverLiked:false;
    const disliked=direction==='dislike'?!(snapshot.dislikes?.[id]||[]).includes(me.id):false;
    void actions.run({key:'feedback:'+kind+':'+id,after:[kind+':'+id],apply:current=>feedback(current,kind,id,me.id,liked,disliked),
      send:signal=>actionRequest(fetch,`/api/${kind==='post'?'posts':'replies'}/${id}/likes`,{method:liked?'POST':'DELETE'},signal),
      commit:(current,result)=>feedback(current,kind,id,me.id,!!result.liked,disliked,Number(result.count)),failure:error=>failed(error)});
    return true;
  };
  const like=(id:string)=>{if(!needAccount()||remoteFeedback('reply',id,'like'))return;setData(d=>{const already=(d.likes[id]||[]).includes(me!.id);const next=replyFeedback(d,id,me!.id,'like');const post=d.posts.find(item=>item.id===id),reply=d.replies.find(item=>item.id===id),replyPost=reply?d.posts.find(item=>item.id===reply.post):undefined,target=post||replyPost,recipient=post?.author||reply?.author;return !already&&target&&recipient?{...next,notices:[...d.notices,...makeNotices(d,me!.id,target.id,'like',`${me!.name} liked your ${reply?'reply':'post'}.`,[recipient])]}:next;});};
  const vote=(id:string,direction:'like'|'dislike')=>{if(!needAccount()||remoteFeedback('post',id,direction))return;setData(d=>{const wasLiked=(d.likes[id]||[]).includes(me!.id);const next=votePost(d,id,me!.id,direction);const target=d.posts.find(post=>post.id===id);return direction==='like'&&!wasLiked&&target?{...next,notices:[...next.notices,...makeNotices(d,me!.id,id,'like',`${me!.name} liked your post.`,[target.author])]}:next;});};
  const dislikeReply=(reply:Reply)=>{if(!needAccount()||remoteFeedback('reply',reply.id,'dislike'))return;setData(current=>replyFeedback(current,reply.id,me!.id,'dislike'));};
  const share=async(p:Post|Reply)=>{
    const reply='post' in p;
    const url=new URL(routeHref({page:'post',value:reply?p.post:p.id,...(reply?{replyId:p.id}:{})}),window.location.origin).href;
    try{
      if(navigator.share)await navigator.share({url});
      else {await navigator.clipboard.writeText(url);setToast(reply?'Reply link copied.':'Post link copied.');}
      if(!reply)setData(d=>recordEngagement(d,{post:p.id,viewer,context:'share',kind:'share',at:Date.now()}));
    }catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))setToast('Could not share the link. Please try again.');}
  };
  const save=(id:string)=>{if(!needAccount())return;setData(d=>({...d,saves:toggle(d.saves,me!.id,id)}));};
  const syncSocial=async()=>{if(local)return;const owner=actions.getSnapshot().current,revision=actions.getRevision();const response=await fetch('/api/social',{credentials:'same-origin'});if(!response.ok)return;const payload=await response.json();if(actions.getSnapshot().current!==owner||actions.getRevision()!==revision)return;setData(current=>{const follows:Record<string,string[]>={};for(const edge of payload.follows||[])(follows[edge.requester]||=[]).push(edge.recipient);const blocks:Record<string,string[]>={};for(const edge of payload.blocks||[])if(edge.blocker===current.current)(blocks[edge.blocker]||=[]).push(edge.blocked);const requests=(payload.requests||[]).map((request:{requester:string;recipient:string;created:number;person:Person})=>({requester:request.requester,recipient:request.recipient,created:request.created}));const people=new Map(current.people.map(person=>[person.id,person]));for(const request of payload.requests||[])people.set(request.person.id,{...people.get(request.person.id),...request.person,color:'sage'});return {...current,follows,blocks,followRequests:requests,people:[...people.values()]};});};
  useEffect(()=>{if(!isPublicServer()||!data.current||routeData.social)return;void syncSocial().catch(()=>undefined);},[data.current,routeData.social]);
  const refreshPublicPosts=async(postIds:string[]=[])=>{
    if(local)return;
    const paths=['/api/posts?limit=100',...[...new Set(postIds)].map(id=>`/api/posts?post=${encodeURIComponent(id)}`)];
    const responses=await Promise.all(paths.map(path=>fetch(path,{credentials:'same-origin'})));
    for(const response of responses)if(response.ok){const payload=await response.json();setData(current=>mergePublicContent(current,payload));}
  };
  const markNotificationsRead=(ids?:string[])=>{
    if(!me)return;
    const apply=(current:Data)=>({...current,notices:current.notices.map(notice=>notice.user===me.id&&(!ids||ids.includes(notice.id))?{...notice,read:true}:notice)});
    if(isPublicServer())void actions.run({key:'notifications',apply,send:signal=>actionRequest(fetch,'/api/notifications/read',{method:'POST',body:JSON.stringify(ids?{ids}:{all:true})},signal),failure:error=>failed(error)});
    else setData(apply);
  };
  const follow=(id:string)=>{if(!needAccount())return;if(isPublicServer()&&/^[0-9a-f-]{36}$/i.test(id)){
    const snapshot=actions.getSnapshot(),actor=me!.id;
    const active=(snapshot.follows[actor]||[]).includes(id)||(snapshot.followRequests||[]).some(request=>request.requester===actor&&request.recipient===id);
    const requested=!active&&getSettings(snapshot,id).privateAccount;
    void actions.run({key:`relationship:${id}`,apply:current=>following(current,actor,id,!active&&!requested,requested),
      send:signal=>actionRequest(fetch,`/api/follows/${id}`,{method:active?'DELETE':'POST'},signal),
      commit:(current,result)=>following(current,actor,id,!!result.following,!!result.requested),failure:error=>failed(error)});
    return;
  }setData(d=>{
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
      setWaitlistSession(false);
      setModal(null);
      setTwoStepEnabled(false);
      setTermsAcceptanceRequired(false);
      
      go('home');
      setToast('Signed out of Rebur.');
    }catch{
      setToast('Could not sign out. Try again.');
    }finally{signingOut.current=false;}
  };
  const startPost=()=>{if(!me){setComposeAfterAccount(true);setModal({kind:'account'});return;}setComposing(true);};
  const applyDraft=(next:DraftBlock[])=>{const normalized=normalizeDraft(next);setDraftBlocks(normalized);setPostBody(normalized.flatMap(block=>block.type==='text'&&block.text?[block.text]:[]).join('\n'));};
  const addDraftMedia=(files:File[])=>{
    if(!mediaUploadsEnabled)return;
    const unsupported=files.some(file=>!isSupportedMediaFile(file));
    const oversized=files.some(file=>file.size>(isVideoFile(file)?MAX_POST_VIDEO_BYTES:MAX_POST_IMAGE_BYTES));
    const candidate=[...draftBlocks,...files.map(file=>({id:uid(),type:'media' as const,file}))];
    const limitError=draftMediaLimitError(candidate);
    if(unsupported||oversized||limitError){const messages:string[]=[];if(unsupported)messages.push('Choose image or video files.');if(oversized)messages.push(`Photos must be at most ${Math.round(MAX_POST_IMAGE_BYTES/1048576)} MiB and videos at most ${Math.round(MAX_POST_VIDEO_BYTES/1048576)} MiB.`);if(limitError)messages.push(limitError);setToast(messages.join(' '));return;}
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
  const submitPost=(pending:Post,send:(signal:AbortSignal)=>Promise<{post:Post;result:any}>,onSaved?:()=>void)=>{
    setSubmittedPostIds(current=>[...new Set([...current,pending.id])]);
    const attempt=()=>{
      if(actions.getSnapshot().current!==pending.author||actions.hasPending(`post:${pending.id}`))return;
      setActionErrors(current=>current.filter(error=>error.target!==pending.id));
      const backup=saveSubmission({kind:'post',entry:pending}).catch(()=>{if(actions.getSnapshot().current===pending.author)setStorageError('Your post could not be backed up on this device.');});
      void actions.run({key:`post:${pending.id}`,apply:current=>putPost(pending.quotedPost||pending.quotedReply?repostState(current,pending.quotedReply?'reply':'post',(pending.quotedReply||pending.quotedPost)!,true,pending.id):current,{...pending,delivery:'sending',deliveryError:undefined}),after:[...(pending.quotedPost?['post:'+pending.quotedPost]:[]),...(pending.quotedReply?['reply:'+pending.quotedReply]:[])],send:async signal=>{await backup;signal.throwIfAborted();return send(signal);},
        commit:(current,{post,result})=>result.needsUploadResume?putPost(current,{...pending,delivery:'failed',deliveryError:'The post is attached but an upload still needs to finish.'}):putPost(pending.quotedPost||pending.quotedReply?repostState(current,pending.quotedReply?'reply':'post',(pending.quotedReply||pending.quotedPost)!,true,pending.id):current,{...post,shortId:result.post?.shortId||post.shortId,publicationState:result.post?.status==='published'?'published':'held',attachments:result.post?.status==='published'?post.attachments:post.attachments?.map(attachment=>({...attachment,state:'processing',processingJobState:'queued'})),delivery:undefined,deliveryError:undefined}),
        success:({result})=>{
          if(result.needsUploadResume){const message='Your full post is attached and held, but an upload needs to finish. Retry to resume it.';setData(current=>putPost(current,{...pending,delivery:'failed',deliveryError:message}));setPublishing(false);failed(new Error(message),attempt,pending.id);setToast(message);return;}
          submissionRetries.current.delete(pending.id);void removeSubmission(pending.author,pending.id).catch(()=>undefined);onSaved?.();
          if(result.post?.status!=='published'){
            setToast(result.message||'Your post is awaiting review.');
          }
        },failure:error=>{setData(current=>putPost(current,{...pending,delivery:'failed',deliveryError:error.message}));setPublishing(false);failed(error,attempt,pending.id);}});
    };
    submissionRetries.current.set(pending.id,attempt);attempt();
  };
  const submitReply=(pending:Reply)=>{
    const attempt=()=>{
      if(actions.getSnapshot().current!==pending.author||actions.hasPending(`reply:${pending.id}`))return;
      setActionErrors(current=>current.filter(error=>error.target!==pending.id));
      const backup=saveSubmission({kind:'reply',entry:pending}).catch(()=>{if(actions.getSnapshot().current===pending.author)setStorageError('Your reply could not be backed up on this device.');});
      void actions.run({key:`reply:${pending.id}`,apply:current=>putReply(current,{...pending,delivery:'sending',deliveryError:undefined}),
        after:['post:'+pending.post,...(pending.parent?['reply:'+pending.parent]:[])],send:async signal=>{await backup;signal.throwIfAborted();return actionRequest(fetch,'/api/replies',{method:'POST',body:JSON.stringify({id:pending.id,postId:pending.post,text:pending.text,...(pending.parent?{parentId:pending.parent}:{})})},signal);},
        commit:(current,result)=>result.status==='published'&&result.reply?putReply(current,{...pending,shortId:result.reply.shortId||result.reply.short_id,delivery:undefined,deliveryError:undefined,created:new Date(result.reply.created_at).getTime()}):{...current,replies:current.replies.filter(item=>item.id!==pending.id)},
        success:result=>{submissionRetries.current.delete(pending.id);void removeSubmission(pending.author,pending.id).catch(()=>undefined);if(result.status!=='published')setToast(result.message||'Your reply is awaiting review.');},
        failure:error=>{setData(current=>putReply(current,{...pending,delivery:'failed',deliveryError:error.message}));failed(error,attempt,pending.id);}});
    };
    submissionRetries.current.set(pending.id,attempt);attempt();
  };
  const sendPostSnapshot=async(pending:Post,snapshot:PostSnapshotBlock[],signal:AbortSignal)=>{
        const uploaded=new Map<string,{id:string;name:string;kind:'image'|'video';alt?:string}>();let needsUploadResume=false;
        for(const block of snapshot){
          if(block.type!=='media')continue;
          signal.throwIfAborted();let uploadId=block.uploadId||'';
          try{uploadId=await ensureDraftUpload(block,signal,pending.author);}
          catch(error){if((error as {name?:string})?.name==='AbortError'||!block.uploadId)throw error;uploadId=block.uploadId;needsUploadResume=true;}
          finally{if(block.uploadId){const preview=pending.attachments?.find(item=>item.id===block.id);if(preview)preview.uploadId=block.uploadId;await saveSubmission({kind:'post',entry:pending}).catch(()=>undefined);}}
          signal.throwIfAborted();
          uploaded.set(block.id,{id:uploadId,name:block.file?.name||block.name||'Attachment',kind:block.file?.type.startsWith('video/')?'video':block.kind||'image',...(block.alt?.trim()?{alt:block.alt.trim().slice(0,1000)}:{})});
        }
        let position=0;const attachments=snapshot.flatMap(block=>block.type==='media'?[{...uploaded.get(block.id)!,position:position++}]:[]);
        let mediaPosition=0;const contentBlocks=snapshot.map(block=>block.type==='text'?{type:'text' as const,text:block.text}:{type:'media' as const,position:mediaPosition++});
        const result=await actionRequest(fetch,'/api/posts',{method:'POST',body:JSON.stringify({id:pending.id,text:pending.text,audience:pending.audience,ai:pending.ai,attachments,contentBlocks})},signal);
        const post:Post={...pending,attachments,blocks:contentBlocks.map((block):PostBlock=>block.type==='text'?block:{type:'media',attachment:attachments[block.position]})};
        return {post,result:{...result,needsUploadResume}};
  };
  useEffect(()=>{
    if(local||!me?.id)return;let cancelled=false;const owner=me.id;
    void loadSubmissions(owner).then(saved=>{
      if(cancelled||actions.getSnapshot().current!==owner)return;
      // Start parents first, allowing dependent replies/reposts to wait for them.
      const rows=orderSubmissions(saved);
      for(const item of rows){
        if(item.kind==='reply'){submitReply(item.entry);continue;}
        const pending=item.entry;
        const savedBlocks=pending.blocks||[];
        const snapshot:PostSnapshotBlock[]=savedBlocks.flatMap((block):PostSnapshotBlock[]=>block.type==='text'?[{id:uid(),type:'text',text:block.text}]:[{id:block.attachment.id,type:'media',file:block.attachment.previewFile,uploadId:block.attachment.uploadId,name:block.attachment.name,kind:block.attachment.kind,alt:block.attachment.alt||undefined}]);
        submitPost(pending,signal=>pending.quotedPost||pending.quotedReply?actionRequest(fetch,'/api/posts',{method:'POST',body:JSON.stringify({id:pending.id,text:pending.text,audience:pending.audience,quotedPost:pending.quotedPost,quotedReply:pending.quotedReply})},signal).then(result=>({post:pending,result})):sendPostSnapshot(pending,snapshot,signal));
      }
    }).catch(()=>{if(!cancelled)setStorageError('Unfinished posts could not be restored from this device.');});
    return()=>{cancelled=true;};
  },[me?.id]);
  const draftText=draftBlocks.flatMap(block=>block.type==='text'?[block.text]:[]).join('\n');
  const draftTextLength=Math.max(draftText.trim().length,draftBlocks.reduce((total,block)=>total+(block.type==='text'?block.text.length:0),0));
  const [draftSaved,setDraftSaved]=useState(false);
  useEffect(()=>{
    setDraftSaved(false);
    if(!composing||!draftBlocks.some(block=>block.type==='media'||block.text.trim()))return;
    const timer=window.setTimeout(()=>setDraftSaved(true),900);
    return()=>window.clearTimeout(timer);
  },[draftBlocks,composing]);
  const publish=async(e:FormEvent)=>{
    e.preventDefault();
    const hasContent=draftBlocks.some(block=>block.type==='media'||block.text.trim());
    if(publishing||!hasContent||!needAccount()||draftStorageReady.current!==me?.id)return;
    const mediaLimitError=draftMediaLimitError(draftBlocks);if(mediaLimitError){setToast(mediaLimitError);return;}
    if(!mediaUploadsEnabled&&draftBlocks.some(block=>block.type==='media')){setToast('Media uploads are paused. Remove attachments to publish text.');return;}
    if(draftTextLength>MAX_POST_CHARS){setToast(`Posts can be up to ${MAX_POST_CHARS.toLocaleString()} characters.`);return;}
    if(postAudience!=='private'&&!mentionsAllowed(draftText))return;
    if(isPublicServer()){
      const actor=me!,snapshot=draftBlocks.slice(),audience=postAudience;
      const previews=snapshot.flatMap(block=>block.type==='media'?[{id:block.id,name:block.file.name,alt:block.alt,kind:block.file.type.startsWith('video/')?'video' as const:'image' as const,previewFile:block.file}]:[]);
      const pending:Post={id:uid(),author:actor.id,text:draftText,topic:'',created:Date.now(),audience,ai,serverBacked:true,attachments:previews,blocks:snapshot.flatMap((block):PostBlock[]=>block.type==='text'?[{type:'text',text:block.text}]:[{type:'media',attachment:previews.find(item=>item.id===block.id)!}])};
      setComposing(false);setPostBody('');setDraftBlocks([{id:uid(),type:'text',text:''}]);setDraftAudience(null);caretRef.current=null;setAi(false);
      submitPost(pending,signal=>sendPostSnapshot(pending,snapshot,signal));
      go('profile',actor.username);return;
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
      const post:Post={id,author:me!.id,text,topic:'',created,ai,audience:postAudience,...(attachments.length?{attachments,blocks}:{})};
      const next={...d,posts:[post,...d.posts]};
      const followers=d.people.filter(person=>(d.follows[person.id]||[]).includes(me!.id)).map(person=>person.id);
      const mentioned=mentionsInText(d,text);
      const notices=postAudience==='private'?[]:[...makeNotices(next,me!.id,id,'post',`${me!.name} published a post.`,followers,created),...makeNotices(next,me!.id,id,'mention',`${me!.name} mentioned you in a post.`,mentioned,created)];
      return {...next,notices:[...d.notices,...notices]};
    });
    setPostBody('');setDraftBlocks([{id:uid(),type:'text',text:''}]);setDraftAudience(null);caretRef.current=null;setPublishing(false);setComposing(false);setAi(false);
    go('post',id,me!.username);setToast(local?'Your test post is saved on this browser.':'Your post is saved for this session.');
  };
  const videoViewerItems=():VideoViewerItem[]=>[...visibleContentData.posts]
    .filter(post=>!blocked.includes(post.author)&&post.delivery!=='failed'&&post.publicationState!=='held')
    .sort((a,b)=>{const rankA=rankedPosts.findIndex(entry=>entry.id===a.id),rankB=rankedPosts.findIndex(entry=>entry.id===b.id);return rankA>=0&&rankB>=0?rankA-rankB:rankA>=0?-1:rankB>=0?1:b.created-a.created;})
    .flatMap(post=>attachmentsOf(post).filter(attachment=>attachment.kind==='video').map(attachment=>({key:`${post.id}:${attachment.id}`,post,attachment})));
  // The expand button on any feed video opens the vertical video viewer, starting at that video.
  useEffect(()=>{
    const open=(event:Event)=>{
      const attachmentId=(event as CustomEvent<{attachmentId?:string}>).detail?.attachmentId;
      if(!attachmentId)return;
      const items=videoViewerItems();
      const start=items.find(item=>item.attachment.id===attachmentId);
      if(!start)return;
      event.preventDefault();
      setVideoViewer({items,startKey:start.key});
    };
    window.addEventListener('rebur:open-video-viewer',open);
    return()=>window.removeEventListener('rebur:open-video-viewer',open);
  },[visibleContentData,blocked]);
  useEffect(()=>{
    if(!(repliesOpen||route.page==='post')||!window.matchMedia('(pointer:coarse)').matches)return;
    try{if(window.localStorage.getItem('rebur.holdTip'))return;window.localStorage.setItem('rebur.holdTip','1');}catch{return;}
    setToast('Tip: press and hold a post or reply for more options.');
  },[repliesOpen,route.page]);
  useEffect(()=>{
    if(!videoViewer)return;
    const known=new Set(videoViewer.items.map(item=>item.key));
    const added=videoViewerItems().filter(item=>!known.has(item.key));
    if(added.length)setVideoViewer(current=>current?{...current,items:[...current.items,...added]}:current);
  },[visibleContentData.posts.length]);
  useEffect(()=>{if(!drawerOpen)return;const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous;};},[drawerOpen]);
  useEffect(()=>{
    if(!composing)return;
    const vv=window.visualViewport,root=document.documentElement;
    if(!vv)return;
    const update=()=>{const open=window.innerHeight-vv.height>120;root.style.setProperty('--vv-height',`${vv.height}px`);root.style.setProperty('--vv-top',`${vv.offsetTop}px`);root.style.setProperty('--composer-inset',open?'0px':'env(safe-area-inset-bottom,0px)');};
    update();vv.addEventListener('resize',update);vv.addEventListener('scroll',update);
    return()=>{vv.removeEventListener('resize',update);vv.removeEventListener('scroll',update);['--vv-height','--vv-top','--composer-inset'].forEach(name=>root.style.removeProperty(name));};
  },[composing]);
  useEffect(()=>{if(!composing)return;const previousOverflow=document.body.style.overflow,previousOverscroll=document.body.style.overscrollBehavior;document.body.style.overflow='hidden';document.body.style.overscrollBehavior='none';return()=>{document.body.style.overflow=previousOverflow;document.body.style.overscrollBehavior=previousOverscroll;};},[composing]);
  useLayoutEffect(()=>{const element=replyRef.current;if(!element)return;element.style.height='auto';element.style.height=Math.min(120,element.scrollHeight)+'px';},[replyDraft,repliesOpen]);
  useEffect(()=>{if(repliesOpen&&replyParent)replyRef.current?.focus();},[repliesOpen,replyParent]);
  const sendReply=async(e:FormEvent)=>{
    e.preventDefault();
    const targetPost=visibleContentData.posts.find(item=>item.id===(repliesPostId||post?.id));
    if(!replyDraft.trim()||!targetPost||!needAccount())return;
    if(!canReplyToPost(data,targetPost,me!.id)){setToast('This post only accepts replies from people the author allows.');return;}
    if(targetPost.audience!=='private'&&!mentionsAllowed(replyDraft))return;
    const text=replyDraft.trim();
    const targetReply=conversationReplyTarget(visibleContentData.replies,targetPost.id,replyNav.depth?replyNav.stack[replyNav.depth-1]:undefined,replyParent);
    if(isPublicServer()&&targetPost.serverBacked){
      const pending:Reply={id:uid(),post:targetPost.id,author:me!.id,text,created:Date.now(),parent:targetReply?.id,serverBacked:true};
      setReplyDraft('');setReplyParent(undefined);replyRef.current?.focus();submitReply(pending);return;
    }
    const root=targetReply?replyThreadRoot(visibleContentData.replies.filter(reply=>reply.post===targetPost.id),targetReply.id):undefined;
    const target=targetReply?.author||targetPost.author,created=Date.now();
    setData(d=>{
      const reply:Reply={id:uid(),post:targetPost.id,author:me!.id,text,created,...(targetReply?{parent:targetReply.id}:{})};
      const notices=targetPost.audience==='private'?[]:[...makeNotices(d,me!.id,targetPost.id,'reply',`${me!.name} replied to your ${root?'reply':'post'}.`,[target],created),...makeNotices(d,me!.id,targetPost.id,'mention',`${me!.name} mentioned you in a reply.`,mentionsInText(d,text),created)];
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
      if(target.serverRepostedByViewer&&target.serverRepostId){
        const repostId=target.serverRepostId;
        void actions.run({key:`post:${repostId}`,apply:current=>repostState(removePost(current,repostId),type,id,false),send:signal=>actionRequest(fetch,`/api/posts/${repostId}`,{method:'DELETE'},signal),failure:error=>failed(error)});
      }
      else setModal({kind:'repost',id,type});
      return;
    }
    const undo=type==='reply'?data.posts.some(post=>post.author===me!.id&&post.quotedReply===id):(data.reposts||[]).some(r=>r.user===me!.id&&r.post===id);
    if(undo){setData(d=>type==='reply'?toggleReplyRepost(d,id):toggleRepost(d,id));setToast('Repost removed.');}
    else setModal({kind:'repost',id,type});
  };
  const repostButton=(p:Post|Reply,type:'post'|'reply'='post')=>{
    const audience='post' in p?data.posts.find(post=>post.id===p.post)?.audience:p.audience;
    const unavailable=audience&&audience!=='everyone'?'Only public posts can be reposted.':type==='post'&&'quotedPost' in p&&(p.quotedPost||p.quotedReply)&&!p.text.trim()&&!attachmentsOf(p as Post).length?'A repost without a comment can’t be reposted.':'';
    if(unavailable)return <button type="button" className={`${type==='reply'?'text-action reply-repost':'post-action'} is-unavailable`} aria-disabled="true" title={unavailable} aria-label={`Repost unavailable. ${unavailable}`} onClick={()=>setToast(unavailable)}><Repeat2 size={type==='reply'?15:17}/><span className={type==='reply'?'':'action-label'}>Repost</span></button>;
    const localReposts=type==='reply'?data.posts.filter(post=>post.quotedReply===p.id&&!blocked.includes(post.author)):data.posts.filter(post=>post.quotedPost===p.id&&!blocked.includes(post.author));
    const active=!!me&&(p.serverBacked?!!p.serverRepostedByViewer:localReposts.some(post=>post.author===me.id));
    const count=p.serverBacked?(p.serverRepostCount||0):localReposts.length;
    return <button className={`${type==='reply'?'text-action reply-repost':'post-action'} ${active?'active':''}`} title={active?'Undo repost':'Repost'} aria-label={type==='reply'?(active?'Undo reply repost':'Repost reply'):(active?'Undo repost':'Repost')} aria-pressed={active} onClick={()=>repost(p.id,type)}><Repeat2 size={type==='reply'?15:17}/>{count>0&&<span className="action-count">{compactNumber(count)}</span>}<span className={type==='reply'?'':'action-label'}>{active?'Reposted':'Repost'}</span></button>;
  };
  const replyRepostButton=(reply:Reply)=>repostButton(reply,'reply');
  const searchBox=(home=false,closeOnSearch=false)=><div className="search-box-wrap"><form className={`search-box ${home?'large':''}`} onSubmit={e=>{search(e);if(closeOnSearch&&query.trim())setFeedSearchOpen(false);}}><Search size={home?21:19} strokeWidth={1.7}/><input autoFocus={closeOnSearch} aria-label="Search posts, replies, or profiles" placeholder="Search anything" value={query} onFocus={()=>{if(!local)void prepareTurnstile().catch(error=>console.warn('Turnstile preload failed; search will retry on submission.',error));}} onChange={e=>setQuery(e.target.value)} maxLength={200}/>{query&&<button type="button" className="icon-button clear-search" aria-label="Clear search" onClick={()=>setQuery('')}><X size={16}/></button>}{!home&&<button className="search-submit" aria-label="Search"><ArrowRight size={18}/></button>}</form>{!home&&<div ref={searchTurnstileMountRef} className="turnstile-mount search-turnstile-mount"/>}</div>;
  const setProfileBlock=(id:string,blocked:boolean)=>{
    if(!needAccount()||!me)return;
    const apply=(current:Data)=>blocking(current,me.id,id,blocked);
    if(isPublicServer())void actions.run({key:`relationship:${id}`,apply,send:signal=>actionRequest(fetch,`/api/blocks/${id}`,{method:blocked?'POST':'DELETE'},signal),failure:error=>failed(error)});
    else setData(apply);
  };
  const toggleProfileBlock=(id:string)=>setProfileBlock(id,!(actions.getSnapshot().blocks[me?.id||'']||[]).includes(id));
  const updatePreferences=(patch:Parameters<typeof updateSettings>[1])=>{
    const apply=(current:Data)=>updateSettings(current,patch);
    const privacy=Object.fromEntries(Object.entries(patch).filter(([key])=>['privateAccount','allowCrawling','allowReplies','allowMentions','postAudience'].includes(key)));
    if(isPublicServer()&&me&&Object.keys(privacy).length)void actions.run({key:`profile:${me.id}`,apply,
      send:signal=>actionRequest(fetch,'/api/profile',{method:'PATCH',body:JSON.stringify(privacy)},signal),failure:error=>failed(error)});
    else setData(apply);
  };
  const resolveRequest=(requester:string,approve:boolean)=>{
    if(!me)return;
    const apply=(current:Data)=>{
      const next=resolveFollowRequest(current,me.id,requester,approve);
      const delta=Number((next.follows[requester]||[]).includes(me.id))-Number((current.follows[requester]||[]).includes(me.id));
      return {...next,people:next.people.map(person=>person.id===me.id&&person.followers!==undefined?{...person,followers:Math.max(0,person.followers+delta)}:person)};
    };
    if(isPublicServer())void actions.run({key:`relationship:${requester}`,apply,send:signal=>actionRequest(fetch,`/api/follow-requests/${requester}`,{method:'POST',body:JSON.stringify({action:approve?'approve':'decline'})},signal),success:()=>markNotificationsRead(actions.getSnapshot().notices.filter(notice=>notice.user===me.id&&notice.kind==='followRequest'&&notice.actor===requester).map(notice=>notice.id)),failure:error=>failed(error)});
    else setData(apply);
  };
  const resetFeed=()=>{
    if(isPublicServer())void actions.run({key:'feed-activity',apply:clearFeedActivity,send:signal=>actionRequest(fetch,'/api/account/activity',{method:'DELETE'},signal),failure:error=>failed(error)});
    else setData(clearFeedActivity);
  };
  const cancelHold=()=>{if(holdTimer.current!==null)window.clearTimeout(holdTimer.current);holdTimer.current=null;holdStart.current=null;};
  const openHoldMenu=(type:'post'|'reply'|'profile',id:string,author:string)=>{
    const item=type==='post'?data.posts.find(entry=>entry.id===id):type==='reply'?data.replies.find(entry=>entry.id===id):undefined;
    if(item?.delivery==='failed')return;
    setHoldMenu({type,id,author});
  };
  // Press and hold (or right-click) on a post, reply or profile opens its controls.
  const holdProps=(type:'post'|'reply'|'profile',id:string,author:string)=>({
    'data-hold':'',
    onPointerDown:(event:ReactPointerEvent<HTMLElement>)=>{
      if(event.pointerType==='mouse'&&event.button!==0)return;
      const interactive=(event.target as Element).closest('a,input,textarea,select,summary,video,button');
      if(interactive&&!interactive.classList.contains('reply-content-open'))return;
      cancelHold();holdFired.current=false;holdStart.current={x:event.clientX,y:event.clientY};
      holdTimer.current=window.setTimeout(()=>{holdTimer.current=null;holdFired.current=true;navigator.vibrate?.(12);openHoldMenu(type,id,author);},480);
    },
    onPointerMove:(event:ReactPointerEvent<HTMLElement>)=>{const start=holdStart.current;if(start&&Math.hypot(event.clientX-start.x,event.clientY-start.y)>10)cancelHold();},
    onPointerUp:cancelHold,onPointerCancel:cancelHold,onPointerLeave:cancelHold,
    onContextMenu:(event:ReactMouseEvent<HTMLElement>)=>{if((event.target as Element).closest('a,input,textarea'))return;event.preventDefault();cancelHold();holdFired.current=false;openHoldMenu(type,id,author);},
    onClickCapture:(event:ReactMouseEvent<HTMLElement>)=>{if(holdFired.current){holdFired.current=false;event.preventDefault();event.stopPropagation();}},
  });
  const moreActionsButton=(type:'post'|'reply'|'profile',id:string,author:string)=><button type="button" className="more-actions-button" aria-haspopup="dialog" onClick={event=>{event.stopPropagation();openHoldMenu(type,id,author);}}>More actions</button>;
  const holdMenuContent=(menu:{type:'post'|'reply'|'profile';id:string;author:string})=>{
    const close=()=>setHoldMenu(null);
    if(menu.type==='profile')return <>
      <button type="button" onClick={()=>{close();if(needAccount())setModal({kind:'report',id:menu.id,type:'profile'});}}><Flag size={18}/>Report profile</button>
      <button type="button" onClick={()=>{close();void toggleProfileBlock(menu.id);}}><Shield size={18}/>{blocked.includes(menu.id)?'Unblock person':'Block person'}</button>
    </>;
    const {type,id,author}=menu;
    const item=(type==='post'?data.posts:data.replies).find(entry=>entry.id===id);
    const copyText=item?.text.trim()?<button type="button" onClick={()=>{close();void navigator.clipboard?.writeText(item.text).then(()=>setToast('Text copied.'),()=>setToast('Could not copy the text.'));}}><Copy size={18}/>Copy text</button>:null;
    return me?.id===author?<>
      {copyText}
      {type==='post'&&<button type="button" onClick={()=>{close();setAnalyticsOpenId(id);}}><BarChart3 size={18}/>Analytics</button>}
      {!(type==='post'&&item&&'publicationState' in item&&item.publicationState==='held')&&<button type="button" onClick={()=>{close();setModal({kind:'edit',id,type});}}><Pencil size={18}/>Edit {type}</button>}
      <button type="button" className="danger-text" onClick={()=>{close();setModal({kind:'delete',id,type});}}><Trash2 size={18}/>Delete {type}</button>
    </>:<>
      {copyText}
      <button type="button" onClick={()=>{close();if(needAccount())setModal({kind:'report',id,type});}}><Flag size={18}/>Report {type}</button>
      {type==='post'&&<button type="button" onClick={()=>{close();setProfileBlock(author,true);}}><Shield size={18}/>Block person</button>}
    </>;
  };
  const closeReplies=()=>{repliesSwitchRequest.current?.abort();setRepliesHistory([]);setRepliesOpen(false);setRepliesPostId(null);setReplyParent(undefined);resetReplyNav();};
  useOverlayHistory(repliesOpen&&route.page!=='post',closeReplies);
  useOverlayHistory(composing,()=>setComposing(false));
  const openReplies=(id:string,anchor:'post'|'replies'='replies')=>{repliesSwitchRequest.current?.abort();if(!repliesOpen)setRepliesHistory([]);setRepliesAnchor(anchor);setRepliesPostId(id);setReplyParent(undefined);resetReplyNav();setRepliesOpen(true);};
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
  const conversationParts=(p:Post,pageMode=false)=>{
    const openPost=()=>{setReplyParent(undefined);setRepliesAnchor('post');resetReplyNav();};
    const replies=visibleContentData.replies.filter(r=>r.post===p.id&&!blocked.includes(r.author));
    const canReply=!!me&&canReplyToPost(data,p,me.id);
    const roots=replyThreads(p.id).map(thread=>thread.root);
    const selectedId=replyNav.depth?replyNav.stack[replyNav.depth-1]:undefined;
    const targetReply=conversationReplyTarget(replies,p.id,selectedId,replyParent);
    const author=person(p.author),replyingTo=targetReply?person(targetReply.author):replyParent===null?person(p.author):undefined;
    const view:ReplyViewProps={replies,person,hold:(id,author)=>holdProps('reply',id,author),more:(id,author)=>moreActionsButton('reply',id,author),actions:replyActions,onOpen:openReply,onProfile:id=>go('profile',person(id)?.username||''),openHistory};
    const content=postGroups(p).filter(group=>p.publicationState!=='held'||group.type==='text').map((group,index)=>group.type==='text'?<div className="post-body conversation-post-link" key={index}><LinkifiedText text={group.text}/></div>:<MediaSet key={index} dataSaver={preferences.dataSaver} autoplay={preferences.autoplayVideos} attachments={group.attachments}/>);
    const footer=<form className="reply-composer notes-composer" onSubmit={sendReply}>
        {(targetReply||replyParent===null)&&<div className="replying-to"><span>Replying to @{replyingTo?.username||'unknown'}</span>{replyParent!==undefined&&<button type="button" className="icon-button" aria-label="Cancel reply to person" onClick={()=>setReplyParent(undefined)}><X size={14}/></button>}</div>}
        <div className="reply-input-row"><Avatar person={me} size="small"/><textarea ref={replyRef} aria-label="Your reply" placeholder={me&&!canReply?'Replies are limited for this post.':targetReply?'Reply to this comment…':'Post your reply…'} disabled={!!me&&!canReply} value={replyDraft} onChange={event=>setReplyDraft(event.target.value)} maxLength={3000} rows={1} required/><button className="button primary small-button conversation-send" aria-label={me?'Post reply':'Join to reply'} disabled={!replyDraft.trim()||!!me&&!canReply}><ArrowRight size={18}/></button></div>
      </form>;
    const panel=<ReplyPanel key={p.id+':'+(selectedId||'post')} postId={p.id} parentId={selectedId} roots={roots} scrollPositions={replyScrollPositions.current} pageScroll={pageMode} anchor={pageMode?'post':repliesAnchor} {...view}
        originalPost={(p.quotedPost||p.quotedReply)
          ?<article className="conversation-original discussion post-thread repost-detail" {...holdProps('post',p.id,p.author)}>{moreActionsButton('post',p.id,p.author)}<div className="post-thread-chain has-match"><div className="result-meta post-thread-header discussion-meta">{postIdentity(p)}<div className="discussion-controls">{p.author!==me?.id&&followButton(p.author)}</div></div><div className="post-thread-content">{postProcessingStatus(p)}{content}</div><div className="post-thread-match">{renderQuote(p,!pageMode)}</div></div>{p.ai&&<span className="ai-label">Author disclosed AI-assisted content</span>}{postActions(p,true,true)}</article>
          :<article className="conversation-original discussion" {...holdProps('post',p.id,p.author)}>{moreActionsButton('post',p.id,p.author)}<div className="conversation-original-header discussion-meta">{postIdentity(p)}<div className="discussion-controls">{p.author!==me?.id&&followButton(p.author)}</div></div>{postProcessingStatus(p)}{content}{p.ai&&<span className="ai-label">Author disclosed AI-assisted content</span>}{postActions(p,true,true)}</article>}
        originalContext={<article className="conversation-original-context" onClick={event=>{const target=event.target as Element;if(target.closest('a,button,input,textarea,select,summary,.media-set'))return;openPost();}}><div className="conversation-context-avatar"><button className="reply-author-avatar" aria-label={'View '+(author?.name||'author')+' profile'} onClick={()=>go('profile',author?.username||'')}><Avatar person={author} size="small"/></button></div><div className="conversation-context-main"><div className="conversation-context-header"><button className="reply-author-profile" onClick={()=>go('profile',author?.username||'')}><PersonName person={author}/></button></div>{content}{renderQuote(p,true)}{postActions(p,false,true)}</div></article>}/>;
    return {panel,footer};
  };
  const repliesSheet=(p:Post)=>{
    const {panel,footer}=conversationParts(p);
    return <ConversationSheet onClose={closeReplies} onBack={replyNav.depth||repliesHistory.length?backConversation:undefined} footer={footer}>{panel}</ConversationSheet>;
  };
  const compactCount=(count:number)=>new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(count);
  const voteButtons=(p:Post)=><span className="post-votes" role="group" aria-label="Post feedback">{(['like','dislike'] as const).map(direction=>{const active=direction==='like'?isLiked(p.id):!!me&&(data.dislikes?.[p.id]||[]).includes(me.id);const Icon=direction==='like'?ThumbsUp:ThumbsDown;return <button key={direction} className={`vote-button ${active?'active':''}`} title={direction==='like'?'Show me more like this':'Show me less of this post'} aria-label={direction==='like'?'Show me more like this':'Show me less of this post'} aria-pressed={!!active} onClick={()=>vote(p.id,direction)}><Icon size={17} fill={active?'currentColor':'none'}/>{direction==='like'&&<span className="action-count">{compactCount(p.serverBacked?(p.serverLikeCount||0):(data.likes[p.id]||[]).length)}</span>}</button>;})}</span>;
  const shareButton=(p:Post)=>p.audience==='private'?null:<button className="post-action" title="Share post" aria-label="Share post" onClick={()=>void share(p)}><Share2 size={17}/><span className="action-label">Share</span></button>;
  const postStats=(p:Post,detail=false)=>{
    const showAi=p.ai&&!detail;
    if(!showAi)return null;
    return <div className="post-stats">
      {showAi&&<span className="ai-label">AI-assisted</span>}
    </div>;
  };
  const saveButton=(p:Post|Reply)=>{
    const kind='post' in p?'reply':'post',saved=isSaved(p.id);
    return <button className={'post-action post-save '+(saved?'active':'')} title={(saved?'Unsave ':'Save ')+kind} aria-label={(saved?'Unsave ':'Save ')+kind} aria-pressed={saved} onClick={()=>save(p.id)}><Bookmark size={17} fill={saved?'currentColor':'none'}/><span className="action-label">{saved?'Saved':'Save'}</span></button>;
  };
  const deliveryStatus=(entry:Post|Reply)=><div className={'delivery-status '+(entry.delivery==='failed'?'delivery-failed':'')} role={entry.delivery==='failed'?'alert':'status'}>
    <span>{entry.deliveryError||'Could not send. Your content has been kept.'}</span>
    {entry.delivery==='failed'&&<button type="button" className="text-action" onClick={()=>submissionRetries.current.get(entry.id)?.()}>Try again</button>}
    {entry.delivery==='failed'&&<button type="button" className="text-action" onClick={()=>{submissionRetries.current.delete(entry.id);setActionErrors(current=>current.filter(error=>error.target!==entry.id));void removeSubmission(entry.author,entry.id).catch(()=>undefined);setData(current=>'post' in entry?{...current,replies:current.replies.filter(item=>item.id!==entry.id)}:{...current,posts:current.posts.filter(item=>item.id!==entry.id)});}}>Dismiss</button>}
  </div>;
  const replyActions=(reply:Reply)=>{
    if(reply.delivery==='failed')return deliveryStatus(reply);
    const likes=reply.serverBacked?(reply.serverLikeCount||0):(data.likes[reply.id]||[]).length;
    const disliked=!!me&&(data.dislikes?.[reply.id]||[]).includes(me.id);
    return <div className="reply-actions" role="group" aria-label="Comment actions">
      <button type="button" className="text-action" title="Reply" aria-label="Reply to comment" onClick={()=>{const onPostPage=route.page==='post'&&!repliesOpen&&repliesPost?.id===reply.post;if(!onPostPage&&(!repliesOpen||repliesPost?.id!==reply.post)){openReplies(reply.post);setReplyNav({stack:[reply.id],depth:1});return;}setReplyParent(reply.id);replyRef.current?.focus();}}><MessageCircle size={16}/><span>{compactNumber(replyDescendantCount(visibleContentData.replies,reply.id))}</span></button>
      <button type="button" className={'text-action '+(isLiked(reply.id)?'active':'')} title="Like reply" aria-label="Like reply" aria-pressed={isLiked(reply.id)} onClick={()=>like(reply.id)}><ThumbsUp size={16} fill={isLiked(reply.id)?'currentColor':'none'}/><span>{compactNumber(likes)}</span></button>
      <button type="button" className={'text-action '+(disliked?'active':'')} title="Dislike reply" aria-label="Dislike reply" aria-pressed={disliked} onClick={()=>void dislikeReply(reply)}><ThumbsDown size={16} fill={disliked?'currentColor':'none'}/></button>
      {replyRepostButton(reply)}{saveButton(reply)}
      {data.posts.find(post=>post.id===reply.post)?.audience!=='private'&&
        <button type="button" className="text-action" title="Share reply" aria-label="Share reply" onClick={()=>void share(reply)}><Share2 size={16}/></button>}
    </div>;
  };
  const postActions=(p:Post,detail=false,inReplies=false)=>p.delivery==='failed'?deliveryStatus(p):<div className={`post-footer ${detail?'detail-footer':''}`}>{postStats(p,detail)}<div className="post-action-row" role="group" aria-label="Post actions">{<button className="post-action" title="Reply" aria-label={`${visibleReplies(p.id).length} ${visibleReplies(p.id).length===1?'reply':'replies'}`} onClick={()=>{if(inReplies){setReplyParent(null);replyRef.current?.focus();}else openReplies(p.id);}}><MessageCircle size={17}/><span className="action-count">{compactCount(visibleReplies(p.id).length)}</span><span className="action-label">{visibleReplies(p.id).length===1?'reply':'replies'}</span></button>}{voteButtons(p)}{repostButton(p)}{saveButton(p)}{shareButton(p)}</div></div>;
  const postIdentity=(post:Post)=>{
    const author=person(post.author);
    return <div className="repost-identity">
      <button className="repost-profile" onClick={()=>go('profile',author?.username||'')} aria-label={`View ${author?.name||'author'} profile`}>
        <Avatar person={author}/>
        <PersonName person={author}/>
      </button>
      <PostBylineMeta entry={post} timeLabel={relative(post.created)} onHistory={()=>openHistory('post',post.id,post.text,post.history)}/>
      {post.audience==='private'&&<span className="post-private-mark" title="Private · Only you"><LockKeyhole size={13}/><span className="sr-only">Private post</span></span>}
    </div>;
  };
  const previewText=(text:string,maxLines=PREVIEW_LINES)=>route.page==='search'?<SearchPreview text={text} query={route.value} maxLines={maxLines}/>:<PreviewText text={text} maxLines={maxLines}/>;
  const renderQuote=(p:Post,inReplies=false)=>{
    if(p.quotedReply){
      const reply=p.quotedReplyData||visibleContentData.replies.find(reply=>reply.id===p.quotedReply);
      if(!reply||blocked.includes(reply.author))return <div className="context-preview quote-context unavailable-quote">This reply is unavailable. It may have been deleted, removed, or made private.</div>;
      const author=person(reply.author);
      return <ConversationPreview person={author} entry={reply} timeLabel={relative(reply.created)} variant="quote" label="Reposted reply" onHistory={()=>openHistory('reply',reply.id,reply.text,reply.history)}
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
    const attachments=original?attachmentsOf(original):[];
    // Gone, blocked, no longer public, or edited down to a repost with no comment of its own.
    const unavailable=!original||blocked.includes(original.author)||(!!original.audience&&original.audience!=='everyone')||((!!original.quotedPost||!!original.quotedReply)&&!original.text.trim()&&!attachments.length);
    if(unavailable||!original)return <div className="context-preview quote-context unavailable-quote">This post is unavailable. It may have been deleted, removed, or made private.</div>;
    const author=person(original.author);
    return <ConversationPreview person={author} entry={original} timeLabel={relative(original.created)} kind="post" variant="quote" label="Reposted" onHistory={()=>openHistory('post',original.id,original.text,original.history)}
      href={routeHref({page:'post',value:original.id})} onOpen={()=>{if(inReplies)void openOriginalInReplies(original.id);else go('post',original.id);}} onProfile={()=>go('profile',author?.username||'')}
      media={<>{attachments.length>0&&<MediaSet dataSaver={preferences.dataSaver} autoplay={preferences.autoplayVideos} attachments={attachments} preview/>}
        {original.ai&&<span className="ai-label">AI-assisted</span>}</>}>
      {original.text&&previewText(original.text,3)}
    </ConversationPreview>;
  };
  const capturePlacement=(p:Post,position?:number)=>{
    if(!listContext)return;
    const entry={post:p.id,context:listContext,position:position??rankedPosts.findIndex(item=>item.id===p.id)};
    clickedPlacement.current=entry;setTimeout(()=>{if(clickedPlacement.current===entry)clickedPlacement.current=null;},0);
  };
  const retryPostProcessing=(p:Post)=>{
    if(p.delivery==='failed'){submissionRetries.current.get(p.id)?.();return;}
    if(!me||p.author!==me.id||actions.hasPending(`post:${p.id}`))return;
    void actions.run({key:`post:${p.id}`,apply:current=>current,
      send:signal=>actionRequest(fetch,`/api/posts/${p.id}/retry-media`,{method:'POST'},signal),
      commit:(current,result)=>({...current,posts:current.posts.map(item=>item.id===p.id?{...item,publicationState:'held',attachments:attachmentsOf(item).map(attachment=>attachment.state==='failed'&&Number(result.retried)>0?{...attachment,state:'processing',processingJobState:'queued',processingError:null}:attachment)}:item)}),
      success:result=>setToast(result.message||'Retry queued for the existing post attachments.'),
      failure:error=>failed(error,()=>retryPostProcessing(p),p.id)});
  };
  const postProcessingStatus=(p:Post)=>{
    const localUpload=p.delivery==='sending'&&attachmentsOf(p).length>0;
    if(p.author!==me?.id||(p.publicationState!=='held'&&!localUpload))return null;
    const attachments=attachmentsOf(p),failedMedia=attachments.some(attachment=>attachment.state==='failed'||attachment.processingJobState==='dead');
    const active=localUpload||attachments.some(attachment=>['requested','uploaded','processing'].includes(attachment.state||'')||['queued','running','retry'].includes(attachment.processingJobState||''));
    const label=failedMedia?'Attachment processing failed.':localUpload?'Uploading your post attachments.':active?'Processing your post attachments.':'Your post is waiting for review.';
    return <div className={`post-processing-status ${failedMedia?'has-processing-error':''}`} role={failedMedia?'alert':'status'}>
      <div className="post-processing-copy"><strong>{failedMedia?'Processing failed':active?'Processing post':'Awaiting review'}</strong><span>{label}</span></div>
      {active&&<div className="upload-progress-track" role="progressbar" aria-label="Post attachment processing" aria-valuetext="Processing; status refreshes automatically"><span/></div>}
      {failedMedia&&<button type="button" className="button secondary small-button" disabled={actions.hasPending(`post:${p.id}`)} onClick={()=>retryPostProcessing(p)}>Retry processing</button>}
    </div>;
  };
  const renderPostCard=(p:Post,{position,surface='feed',reply}:{position?:number;surface?:'feed'|'search';reply?:Reply}={})=>{
    const match=reply??(surface==='search'?matchingReply(searchData,p,route.value,searchIndex):undefined);
    const byline=<>{postIdentity(p)}{p.author!==me?.id&&followButton(p.author)}</>;
    const groups=postGroups(p),previewGroups=p.publicationState==='held'?groups.filter(group=>group.type==='text'):groups;
    const body=<PostPreviewBody groups={previewGroups} href={routeHref({page:'post',value:p.id})} onOpen={()=>go('post',p.id)}
      transform={previewText} dataSaver={preferences.dataSaver} autoplay={preferences.autoplayVideos}
      repost={!!(p.quotedPost||p.quotedReply)} searchQuery={surface==='search'?route.value:undefined}/>;
    const matchPreview=match&&<ConversationPreview person={person(match.author)} entry={match} replyCount={previewReplyCount(match.id)} onHistory={()=>openHistory('reply',match.id,match.text,match.history)}
      timeLabel={relative(match.created)} variant="thread"
      onProfile={()=>go('profile',person(match.author)?.username||'')}
      onOpen={()=>{openReplies(p.id);setReplyNav({stack:[match.id],depth:1});}}
      media={replyActions(match)}>
      <SearchPreview text={match.text} query={route.value} maxLines={3}/>
    </ConversationPreview>;
    const quote=renderQuote(p),quoteAsReply=!match&&!!quote;
    return <article className={`result post-thread ${(p.quotedPost||p.quotedReply)?'comment-repost':''}`} key={reply?`reply:${reply.id}`:p.id} onKeyDownCapture={()=>capturePlacement(p,position)} onClickCapture={e=>{capturePlacement(p,position);const anchor=(e.target as Element).closest('a');if(anchor&&anchor.getAttribute('href')===routeHref({page:'post',value:p.id}))noteClick(p.id);}} onClick={e=>{const target=e.target as Element;if(target.closest('button,a,input,textarea,select,.context-preview'))return;go('post',p.id);}} data-post-id={listContext?p.id:undefined} data-context={listContext||undefined} data-position={listContext?(position??rankedPosts.findIndex(item=>item.id===p.id)):undefined} aria-label={(p.quotedPost||p.quotedReply)?`Open repost by ${person(p.author)?.name||'author'}`:`Open post by ${person(p.author)?.name||'author'}`}>
      <div className={`post-thread-chain${match?' has-thread':''}${quoteAsReply?' has-match':''}`}>
        <div className="result-meta post-thread-header">{byline}</div>
        <div className="post-thread-content">{postProcessingStatus(p)}{body}{quoteAsReply?null:quote}</div>
        {match&&<div className="post-thread-actions">{postActions(p)}</div>}
        {matchPreview&&<div className="post-thread-reply">{matchPreview}</div>}
        {quoteAsReply&&<div className="post-thread-match">{quote}</div>}
      </div>
      {!match&&postActions(p)}
    </article>;
  };
  const postCard=(p:Post)=>renderPostCard(p);
  const libraryReplyCard=(post:Post,reply:Reply,kind:'liked'|'saved')=><div className="saved-reply-card" key={kind+':'+reply.id}>
    <span className="saved-reply-label">{kind==='liked'?'Liked reply':'Saved reply'}</span>
    <ConversationPreview person={person(reply.author)} entry={reply} timeLabel={relative(reply.created)} variant="search" onHistory={()=>openHistory('reply',reply.id,reply.text,reply.history)}
      href={routeHref({page:'post',value:post.id,replyId:reply.id})}
      onProfile={()=>go('profile',person(reply.author)?.username||'')}
      onOpen={()=>{openReplies(post.id);setReplyNav({stack:[reply.id],depth:1});}}
      media={replyActions(reply)}>
      <PreviewText text={reply.text} maxLines={3}/>
    </ConversationPreview>
  </div>;
  const feedCard=(entry:ReturnType<typeof feedEntries>[number])=>postCard(entry.post);
  const renderRanked=(posts:Post[],surface:'feed'|'search')=>posts.map((post,position)=>renderPostCard(post,{position,surface}));
  const empty=(title:string,body:ReactNode,icon:ReactNode=<Search size={25}/>,action?:ReactNode)=><div className={`empty-state${action?' empty-state--action':''}`}><span className="empty-icon">{icon}</span><h2>{title}</h2><p>{body}</p>{action&&<div className="empty-state-action">{action}</div>}</div>;
  const discoveryControls=<DiscoveryControls result={discovery} search={route.page==='search'}/>;
  const onFeedPage=route.page==='for-you'||route.page==='following';
  const {pull,ready:pullReady}=usePullToRefresh(onFeedPage&&!!me,()=>discovery.refresh());
  const [newPosts,setNewPosts]=useState(false);
  const newestLoaded=useRef(0);
  newestLoaded.current=rankedPosts.reduce((latest,entry)=>Math.max(latest,entry.created),0);
  useEffect(()=>{
    setNewPosts(false);
    if(!onFeedPage||!isPublicServer())return;
    const timer=window.setInterval(async()=>{
      if(document.visibilityState!=='visible')return;
      try{
        const params=new URLSearchParams({limit:'20'});
        if(route.page==='following')params.set('feed','following');
        const response=await fetch('/api/posts?'+params,{credentials:'same-origin'});
        if(!response.ok)return;
        const payload=await response.json();
        const latest=Math.max(0,...(payload.posts||[]).map((post:{created:string|number})=>new Date(post.created).getTime()));
        if(latest>newestLoaded.current)setNewPosts(true);
      }catch{/* try again on the next check */}
    },60000);
    return()=>window.clearInterval(timer);
  },[route.page]);
  const editPost=modal?.kind==='edit'&&modal.type==='post'?data.posts.find(post=>post.id===modal.id&&post.author===me?.id):undefined;
  const repostTarget=modal?.kind==='repost'?(modal.type==='reply'?data.replies.find(reply=>reply.id===modal.id):data.posts.find(post=>post.id===modal.id)):undefined;
  const composerContent=<>
    <div className="composer-blocks">{draftBlocks.map((block,index)=>block.type==='text'
      ?<div className="composer-text-block" key={block.id}><AutoTextarea value={block.text} label={draftBlocks.length>1?`Post text ${index+1}`:'Post text'} placeholder={draftBlocks.length>1?'Add more text…':'Write a post…'} autoFocus={focusBlock===block.id||(index===0&&draftBlocks.length===1)} rows={index===0&&draftBlocks.length===1?6:1} maxLength={Math.max(block.text.length,MAX_POST_CHARS-(draftTextLength-block.text.length))} onCaret={pos=>{caretRef.current={id:block.id,pos};}} onChange={text=>applyDraft(draftBlocks.map(item=>item.id===block.id?{...item,text}:item))}/>{block.keep&&!block.text&&index!==draftBlocks.length-1&&<button type="button" className="icon-button composer-remove-text" aria-label="Remove text box" onClick={()=>applyDraft(draftBlocks.filter(item=>item.id!==block.id))}><X size={14}/></button>}</div>
      :<Fragment key={block.id}>{(index===0||draftBlocks[index-1].type==='media')&&<button type="button" className="composer-add-text" onClick={()=>addDraftText(index)}>Add text</button>}<ComposerMediaRow name={block.file.name} media={<PostMedia dataSaver={preferences.dataSaver} file={block.file} preview/>}><ComposerMediaControls name={block.file.name} disabled={publishing} canMoveUp={index>0} canMoveDown={draftBlocks.slice(index+1).some(item=>item.type==='media'||item.text.trim())}
        onMove={direction=>moveDraftBlock(index,direction)} onRemove={()=>applyDraft(draftBlocks.filter(item=>item.id!==block.id))}/></ComposerMediaRow>{block.file.type.startsWith('image/')&&<label className="composer-alt"><span>Image description</span><input type="text" value={block.alt||''} maxLength={1000} disabled={publishing} placeholder="Describe this photo for people who can’t see it" onChange={event=>applyDraft(draftBlocks.map(item=>item.id===block.id&&item.type==='media'?{...item,alt:event.target.value}:item))}/></label>}</Fragment>)}</div>
    <div className="composer-toolbar"><div className="composer-options">{mediaUploadsEnabled&&<>{(['gallery','camera'] as const).map(source=><input key={source} ref={source==='gallery'?mediaInput:cameraInput} type="file" accept="image/*,video/*" multiple={source==='gallery'} capture={source==='camera'?'environment':undefined} hidden onChange={e=>{const selected=Array.from(e.target.files||[]);e.target.value='';if(selected.length)addDraftMedia(selected);}}/>)}<button type="button" className="composer-tool-button" aria-label="Add photos or videos" title="Add photos or videos" disabled={publishing||draftBlocks.filter(block=>block.type==='media').length>=MAX_POST_MEDIA} onClick={()=>mediaInput.current?.click()}><ImageIcon size={22}/>{draftBlocks.some(block=>block.type==='media')&&<span className="composer-tool-count">{draftBlocks.filter(block=>block.type==='media').length}/{MAX_POST_MEDIA}</span>}</button><button type="button" className="composer-tool-button" aria-label="Take a photo or video" title="Take a photo or video" disabled={publishing||draftBlocks.filter(block=>block.type==='media').length>=MAX_POST_MEDIA} onClick={()=>cameraInput.current?.click()}><Camera size={22}/></button><small className="composer-media-limit">Up to {MAX_POST_MEDIA} items; at most {MAX_POST_VIDEOS} video, {MAX_POST_VIDEO_DURATION_SECONDS/60} minutes and {Math.round(MAX_POST_VIDEO_BYTES/1048576)} MiB per video.</small></>}<button type="button" className={`composer-tool-button composer-ai-toggle${ai?' active':''}`} aria-pressed={ai} aria-label="AI-assisted content" title={ai?'AI-assisted: on':'Mark as AI-assisted'} disabled={publishing} onClick={()=>setAi(value=>!value)}><Sparkles size={22}/>{ai&&<span className="composer-tool-count">AI</span>}</button></div>
    <div className="composer-bottom"><small aria-live="polite">{draftTextLength.toLocaleString()} / {MAX_POST_CHARS.toLocaleString()}</small></div></div>
  </>;
  const composer=<form className="composer notes-composer create-post-composer" onSubmit={publish}>
    <div className="composer-topbar"><button type="button" className="icon-button composer-close" aria-label="Close editor" onClick={()=>setComposing(false)}><X size={22}/></button><span className="composer-title-wrap"><strong className="composer-title">New post</strong><small className="composer-saved" aria-live="polite">{draftSaved?'Draft saved':''}</small></span><button className="button primary composer-post" disabled={publishing||draftStorageReady.current!==me?.id||draftTextLength>MAX_POST_CHARS||!draftBlocks.some(block=>block.type==='media'||block.text.trim())}>{publishing?'Saving…':'Post'}</button></div>
    <PostComposerAuthor person={me} audience={<PostAudienceSelect value={postAudience} onChange={selectPostAudience}
      disabled={publishing||draftStorageReady.current!==me?.id}/>}/>{composerContent}
  </form>;
  const notFoundAddress=notFoundDisplayUrl(route.value||`${routerLocation.pathname}${routerLocation.search}${routerLocation.hash}`,typeof window==='undefined'?'https://www.rebur.net':window.location.origin);
  const browsePage=['home','for-you','following','search'].includes(route.page);
  const officialPage=['terms','privacy','guidelines','help'].includes(route.page);
  const pageTitle=route.page==='settings'?settingsPageTitle(route.value):route.page==='profile'?'Profile':route.page==='post'?'Post':route.page==='notifications'?'Notifications':route.page==='messages'?'Messages':route.page==='analytics'?'Post analytics':route.page==='terms'?'Terms of Service':route.page==='privacy'?'Privacy Policy':route.page==='guidelines'?'Community Guidelines':route.page==='help'?'Help center':'Page not found';
  const feedHeader=route.page==='for-you'||route.page==='following';
  const notificationList=notices.length?notices.slice().reverse().map(n=><div className="notice-item" key={n.id}><button className={`notice ${n.read?'':'unread'}`} onClick={()=>{void markNotificationsRead([n.id]);if(n.post.startsWith('profile:')){const target=person(n.post.slice(8));if(target)go('profile',target.username);}else go('post',n.post);}}><Avatar person={person(n.actor)} size="small"/><span className="notice-content"><PersonName person={person(n.actor)}/><span>{n.text}</span><small>{relative(n.created)}</small></span></button>{n.kind==='followRequest'&&me&&hasFollowRequest(n.actor,me.id)&&<div className="notice-request-actions"><button className="button primary small-button" onClick={()=>resolveRequest(n.actor,true)}>Approve</button><button className="button secondary small-button" onClick={()=>resolveRequest(n.actor,false)}>Decline</button></div>}</div>):<div className="panel-empty"><Bell size={25}/><strong>No notifications yet</strong><p>Updates about replies and followed accounts will appear here.</p></div>;
  return <div className={`app ${browsePage?'browse-app':'focus-app'} ${route.page==='home'?'home-app':''} ${route.page==='for-you'||route.page==='following'?'feed-app':''} ${route.page==='settings'?'settings-app':''} ${route.page==='not-found'?'not-found-app':''}`}>
    {browsePage&&<><header className={`header${me?' header-has-profile':''}`}>
      {me&&<div className="header-profile-control">
        <button type="button" className="header-profile-tab" aria-label="Open account sidebar" aria-haspopup="dialog" aria-expanded={drawerOpen} aria-controls="account-drawer" onClick={()=>{setDrawerOpen(true);}}>
          <span className="header-profile-avatar"><Avatar person={me} size="medium"/>{unread>0&&<span className="header-profile-badge" aria-label={`${unread} unread notifications`}>{unread>9?'9+':unread}</span>}</span>
        </button>
      </div>}
      <a className="wordmark" href={routeHref({page:defaultTab(data),value:''})} aria-label="Rebur home" onClick={e=>{if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();go(defaultTab(data));}}}><img className="brand-logo" src="/logo.svg" alt="" width={32} height={32}/><span className="brand-name">Rebur</span><span className="beta-badge brand-beta">Beta</span></a>
      {route.page!=='home'&&route.page!=='for-you'&&route.page!=='following'&&route.page!=='settings'&&<div className="header-search">{searchBox()}</div>}
      <div className="header-actions">
      <div className={`menu-anchor account-menu-anchor${me?' has-account-menu':''}`}>{me?<button className="account-button desktop-account-button" aria-label="Open account sidebar" aria-haspopup="dialog" aria-expanded={drawerOpen} aria-controls="account-drawer" onClick={()=>{setDrawerOpen(true);}}><Avatar person={me} size="small"/></button>:<button className="button join-button" onClick={()=>setModal({kind:'account',id:waitlistSession?'waitlist':undefined})}>{waitlistSession?'Your waitlist':'Join'}<ArrowRight size={15}/></button>}</div>
      </div>
      {feedHeader&&feedSearchOpen&&<div id="feed-search" className="feed-search-form" onKeyDown={e=>{if(e.key==='Escape'){setFeedSearchOpen(false);document.querySelector<HTMLButtonElement>('[aria-controls="feed-search"]')?.focus();}}}>{searchBox(false,true)}</div>}</header>
    {me&&<nav className="primary-tabs" aria-label="Main navigation"><div className="primary-tabs-inner"><button className={route.page==='for-you'?'active':''} aria-current={route.page==='for-you'?'page':undefined} onClick={()=>{setData(d=>updateSettings(d,{followingFeed:false}));go('for-you');}}>For You</button><button className={route.page==='following'?'active':''} aria-current={route.page==='following'?'page':undefined} onClick={()=>{setData(d=>updateSettings(d,{followingFeed:true}));go('following');}}>Following</button></div></nav>}</>}
    {!browsePage&&route.page!=='not-found'&&route.page!=='messages'&&<PageBar
      title={pageTitle} centered={route.page==='post'} onBack={route.page==='post'&&(replyNav.depth||repliesHistory.length)?backConversation:back}
      backLabel={settingsSection&&(!canGoBack||backState?.settingsParent)?'Back to Settings':'Go back'}
      actions={route.page==='post'
        ?(post&&!blocked.includes(post.author)?<button type="button" className="icon-button" aria-label="Close post" onClick={back}><X size={21}/></button>:undefined)
        :undefined}
    />}
    {storageError&&route.page!=='settings'&&<div className="storage-warning" role="alert">{storageError}</div>}
    {robots&&<meta name="robots" content={robots}/>}
    {canonicalPostUrl&&<link rel="canonical" href={canonicalPostUrl}/>}
    {!me&&!waitlistSession&&browsePage&&!local&&<BetaNotice/>}
    <main id="main-content" className={route.page==='settings'?'settings-main':''}>
      {surpriseQuiet&&route.page!=='home'&&<div className="surprise-note" role="status"><Compass size={17} aria-hidden="true"/>Nothing to explore yet.</div>}
      {route.page==='home'&&<section className="home-content"><div className="home-search"><SearchGreeting name={me?.name}/>{searchBox(true)}<div className="search-actions"><button className="button primary" onClick={()=>search()} disabled={!query.trim()}>Search<ArrowRight size={17}/></button><button className="button secondary" onClick={surprise}><Shuffle size={17}/>Surprise me</button></div><div ref={searchTurnstileMountRef} className="turnstile-mount search-turnstile-mount"/>{surpriseQuiet&&<p className="surprise-note" role="status"><Compass size={17} aria-hidden="true"/>Nothing to explore yet.</p>}</div></section>}
      {(route.page==='for-you'||route.page==='following')&&<div className="content-shell results-layout feed-layout"><section className="results-main"><h1 className="sr-only">{route.page==='following'?'Following':'For You'}</h1>{pull>0&&<div className="pull-refresh" style={{height:pull}} aria-hidden="true">{pullReady?'Release to refresh':'Pull to refresh'}</div>}{newPosts&&<button type="button" className="new-posts-pill" onClick={()=>{setNewPosts(false);window.scrollTo({top:0,behavior:'smooth'});discovery.refresh();}}>New posts</button>}{route.page==='for-you'&&<div className="feed-view-controls" role="group" aria-label="Feed view"><button aria-pressed="true">Recommended</button></div>}{rankedPosts.length?(route.page==='following'?followingPosts.map(feedCard):renderRanked(rankedPosts,'feed')):discovery.loading?<FeedSkeleton/>:!discovery.loading&&!discovery.error&&empty(route.page==='following'?'Your Following feed starts with a follow':'No posts yet',route.page==='following'?'Follow people from their profiles to see their latest posts here.':'New posts will show up here.')}{discoveryControls}</section></div>}

      {route.page==='search'&&<div className="content-shell results-layout search-layout"><section className="results-main"><div className="results-heading search-results-heading"><h1 className="sr-only">Search results</h1><p className="search-result-count">{discovery.loading&&!resultCount?'Searching…':`${resultCount.toLocaleString()} ${resultCount===1?'result':'results'}${discovery.hasMore?' loaded':''}`}</p></div>{route.value.startsWith('@')?<div className="profile-results">{data.people.filter(p=>p.username.includes(route.value.slice(1).toLowerCase())&&!blocked.includes(p.id)).map(p=><button className="person-result" key={p.id} onClick={()=>go('profile',p.username)}><Avatar person={p}/><span className="person-summary"><PersonName person={p}/>{p.bio&&<small>{p.bio}</small>}</span><ChevronRight size={18}/></button>)}{!data.people.some(p=>p.username.includes(route.value.slice(1).toLowerCase())&&!blocked.includes(p.id))&&empty('No profiles found','Try searching for another username.')}</div>:results.length?renderRanked(results,'search'):!discovery.loading&&!discovery.error&&empty('Nothing here just yet','Why not be the first to share something?',<Search size={26}/>,!me&&!waitlistSession&&!local?<button type="button" className="button primary small-button" onClick={()=>setModal({kind:'account',id:'signup'})}>Join the waitlist<ArrowRight size={15} aria-hidden="true"/></button>:undefined) }{!route.value.startsWith('@')&&discoveryControls}</section></div>}
      {route.page==='messages'&&(me?<MessagesPage conversationId={route.value} onOpen={id=>void go('messages',id)} onClose={()=>void go('messages')} notify={setToast}/>:<div className="narrow-content"><p>Sign in to see your messages.</p></div>)}
      {route.page==='notifications'&&<div className="notifications-page narrow-content"><div className="notifications-page-heading"><div><h1>Notifications</h1><p>Updates about replies, follows, and activity on your account.</p></div>{unread>0&&<button className="button secondary small-button" onClick={()=>void markNotificationsRead()}>Mark all read</button>}</div><section className="notifications-list" aria-label="Notifications">{notificationList}</section></div>}
      {route.page==='post'&&(post&&!blocked.includes(post.author)?(()=>{const {panel,footer}=conversationParts(post,true);return <div className="discussion-shell conversation-sheet conversation-page"><h1 className="sr-only">Post</h1>{panel}<div className="replies-sheet-footer conversation-page-footer">{footer}</div></div>;})():<div className="narrow-content">{empty('Post unavailable','This post may have been deleted, muted, or its author is blocked.')}</div>)}
      {route.page==='profile'&&<h1 className="sr-only">{profile?`${profile.name} profile`:'Profile'}</h1>}
      {route.page==='profile'&&(profile?<div className="profile-shell profile-page"><div className="profile-top" {...(profile.id!==me?.id?holdProps('profile',profile.id,profile.id):{})}>{profile.id!==me?.id&&moreActionsButton('profile',profile.id,profile.id)}<Avatar person={profile} size="large"/><div className="profile-identity">
        <div className="profile-name-line"><h2>{profile.name}<VerifiedBadge verified={profile.verified}/></h2><span className="profile-username">@{profile.username}</span></div>
        <div className="profile-counts">
          <button type="button" onClick={()=>setConnectionList('following')}><strong>{profile.followingCount??(data.follows[profile.id]||[]).length}</strong> Following</button>
          <button type="button" onClick={()=>setConnectionList('followers')}><strong>{profile.followers??Object.values(data.follows).filter(ids=>ids.includes(profile.id)).length}</strong> Followers</button>
        </div>
      </div>
      {profile.bio&&<p className="profile-bio"><LinkifiedText text={profile.bio}/></p>}
      <div className="profile-follow-button">{profile.id===me?.id
        ?<button type="button" className="button secondary follow-result profile-edit-button" onClick={()=>setModal({kind:'editProfile'})}>Edit profile</button>
        :followButton(profile.id)}</div>
      </div>{blocked.includes(profile.id)?empty('You’ve blocked this person','Unblock them from Profile options to see their contributions.'):<><ProfileContributions key={profile.id+':'+data.current} data={visibleContentData} profile={profile}
        discovery={discovery} submittedPostIds={submittedPostIds} readRevision={actions.getRevision}
        onContent={payload=>setData(current=>mergePublicContent(current,payload))}
        postCard={postCard} replyCard={(post,reply)=>renderPostCard(post,{reply})} libraryReplyCard={libraryReplyCard} empty={empty}/></>}</div>:<div className="narrow-content">{empty('Profile not found','Try searching for another username.')}</div>)}
      {route.page==='settings'&&<SettingsPage data={data} section={route.value} accountAccessEnabled={!local} accountEmail={routeData.session?.user?.email} accountDeletion={routeData.deletion} storageError={storageError} onSection={openSettingsSection} onUpdate={updatePreferences} onHomepage={setHomepage} onEdit={()=>setModal({kind:'editProfile'})} onJoin={()=>setModal({kind:'account'})} onSignOut={()=>void signOut()} onUnblock={id=>setProfileBlock(id,false)} onResolveFollow={resolveRequest} onExport={exportAccount} onMarkRead={()=>void markNotificationsRead()} onResetFeedActivity={resetFeed} onPrivacyChange={(privacy,purpose,enabled)=>{setData(current=>current.current===data.current?({...current,privacy,personalizationRestricted:privacy.personalizationRestricted,analyticsRestricted:privacy.analyticsRestricted,activityRestricted:privacy.activityRestricted,autoplayRestricted:privacy.autoplayRestricted,engagement:purpose==='personalization'||privacy.activityRestricted?[]:current.engagement,settings:{...current.settings,[current.current!]:{...current.settings?.[current.current!],...(purpose==='personalization'?{personalizeInterests:enabled}:{})}}}):current);}} onAgeRestrictionsChange={(activityRestricted,autoplayRestricted,privacy)=>setData(current=>current.current===data.current?{...current,privacy,personalizationRestricted:privacy?.personalizationRestricted,analyticsRestricted:privacy?.analyticsRestricted,activityRestricted,autoplayRestricted,engagement:privacy?.personalizationRestricted||activityRestricted?[]:current.engagement}:current)} onInfo={kind=>setModal({kind})} twoStepEnabled={twoStepEnabled} onSetTwoStep={requestTwoStepChange} onSetPush={(enabled,send)=>{if(me)void actions.run({key:'push:'+me.id,apply:current=>updateSettings(current,{notifyPush:enabled}),send,failure:error=>failed(error)});}}/>}
      {route.page==='terms'&&<div className="narrow-content legal-page"><TermsOfService onContact={()=>{void go('help');}}/></div>}
      {route.page==='privacy'&&<div className="narrow-content legal-page"><PrivacyPolicy onContact={()=>{void go('help');}}/></div>}
      {route.page==='guidelines'&&<div className="narrow-content legal-page"><CommunityGuidelines onContact={()=>{void go('help');}}/></div>}
      {route.page==='help'&&<div className="narrow-content support-page">{!me&&new URLSearchParams(routerLocation.search).get('account')==='age-restricted'&&<p className="account-feedback error" role="alert">Your account is restricted because it does not meet Rebur’s minimum age. Contact us here if this was a mistake.</p>}<HelpFaq/><ContactSupport key={data.current||'guest'} accountId={data.current} localTickets={data.supportTickets||[]} onLocalTicket={ticket=>setData(current=>({...current,supportTickets:[ticket,...(current.supportTickets||[]).filter(item=>item.id!==ticket.id)]}))} actionStore={actions} onActionError={failed}/></div>}
      {!['home','search','for-you','following','post','profile','notifications','settings','analytics','terms','privacy','guidelines','help'].includes(route.page)&&<div className="narrow-content not-found-content"><h1 className="sr-only">Page not found</h1>{empty('Page not found',<>This page doesn’t exist. Requested URL:<code className="not-found-url">{notFoundAddress}</code></>,undefined,<a className="button primary" href={routeHref({page:defaultTab(data),value:''})}>Return home</a>)}</div>}
      {route.page==='analytics'&&<div className="narrow-content"><h1 className="sr-only">Post analytics</h1><AnalyticsPage data={data} id={route.value} onBack={back}/></div>}
    </main>
    {repliesOpen&&repliesPost&&repliesSheet(repliesPost)}
    {connectionList&&route.page==='profile'&&profile&&<Dialog title={connectionList==='followers'?'Followers':'Following'} close={()=>setConnectionList(null)}>
      <ProfileConnections key={profile.id+connectionList} data={data} profile={profile} list={connectionList} onOpen={username=>{setConnectionList(null);go('profile',username);}} onFollow={follow}/>
    </Dialog>}
    {analyticsOpenId&&<Dialog title="Post analytics" close={()=>setAnalyticsOpenId(null)}><AnalyticsPage data={data} id={analyticsOpenId} onBack={()=>setAnalyticsOpenId(null)}/></Dialog>}
    {historyEntry&&<VersionHistoryDialog key={`${historyEntry.target.type}:${historyEntry.target.id}`} target={historyEntry.target} currentText={historyEntry.currentText} localHistory={historyEntry.versions} local={local} fetcher={fetch} close={()=>setHistoryEntry(null)}/>}
    {(browsePage||officialPage)&&<Footer local={local}/>}
    {me&&route.page!=='not-found'&&!(route.page==='messages'&&route.value)&&<nav className="bottom-nav" aria-label="Main navigation">
      <button type="button" className={`bottom-nav-item${['home','for-you','following'].includes(route.page)?' active':''}`} aria-current={['home','for-you','following'].includes(route.page)?'page':undefined} onClick={()=>void go('for-you')}><HomeIcon filled={['home','for-you','following'].includes(route.page)}/><span>Home</span></button>
      <button type="button" className={`bottom-nav-item${route.page==='home'||route.page==='search'?' active':''}`} aria-current={route.page==='home'||route.page==='search'?'page':undefined} onClick={()=>void go('home')}><Search size={21} strokeWidth={1.8} aria-hidden="true"/><span>Search</span></button>
      <button type="button" className="bottom-nav-create" aria-label="Create post" onClick={startPost}><Plus size={30} strokeWidth={2.8} aria-hidden="true"/></button>
      <button type="button" className={`bottom-nav-item${route.page==='messages'?' active':''}`} aria-current={route.page==='messages'?'page':undefined} onClick={()=>void go('messages')}><MessagesIcon/><span>Messages</span></button>
      <button type="button" className={`bottom-nav-item${route.page==='profile'&&route.value===me.username?' active':''}`} onClick={()=>void go('profile',me.username)}><ProfileIcon/><span>Profile</span></button>
    </nav>}
    {me&&drawerOpen&&<div className="account-drawer-layer" onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();closeDrawerAnimated();}}}>
      <div ref={drawerBackdropRef} className="account-drawer-backdrop" onClick={closeDrawerAnimated}/>
      <aside ref={drawerRef} id="account-drawer" className="account-drawer" role="dialog" aria-modal="true" aria-label="Account" onPointerDown={drawerPointerDown} onPointerMove={drawerPointerMove} onPointerUp={drawerPointerEnd} onPointerCancel={drawerPointerEnd} onClickCapture={event=>{if(drawerDragged.current){event.preventDefault();event.stopPropagation();drawerDragged.current=false;}}}>
        <div className="account-drawer-head">
          <button type="button" className="account-drawer-profile" onClick={()=>{setDrawerOpen(false);go('profile',me.username);}}><Avatar person={me} size="large"/><span className="account-drawer-name"><strong>{me.name}<VerifiedBadge verified={me.verified}/></strong><small>@{me.username}</small></span></button>
        </div>
        <nav className="account-drawer-nav" aria-label="Account">
          <button type="button" onClick={()=>{setDrawerOpen(false);go('notifications');}}><Bell size={20}/>Notifications{unread>0&&<strong className="account-drawer-count">{unread>99?'99+':unread}</strong>}</button>
          {!local&&<button type="button" onClick={()=>{setDrawerOpen(false);setModal({kind:'account',id:'waitlist'});}}><Users size={20}/>Beta invitations</button>}
          <div className="menu-divider"/>
          <button type="button" onClick={()=>{setDrawerOpen(false);go('settings');}}><Settings size={20}/>Settings</button>
          <button type="button" onClick={()=>{setDrawerOpen(false);void signOut();}}><LogOut size={20}/>Sign out</button>
        </nav>
      </aside>
    </div>}
    {videoViewer&&<VideoViewer items={videoViewer.items} startKey={videoViewer.startKey} onClose={()=>setVideoViewer(null)} onNearEnd={()=>{if(discovery.hasMore&&!discovery.loading)discovery.loadMore();}} onDoubleTapLike={item=>{if(!isLiked(item.post.id))vote(item.post.id,'like');}} renderInfo={item=><>
      <div className="video-viewer-author">{postIdentity(item.post)}{item.post.author!==me?.id&&followButton(item.post.author)}</div>
      {item.post.text.trim()&&<ViewerCaption text={item.post.text}/>}
      {postActions(item.post)}
    </>}/>}
    {holdMenu&&<div className="hold-menu-layer" onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();setHoldMenu(null);}}}>
      <div className="hold-menu-backdrop" onClick={()=>setHoldMenu(null)}/>
      <div className="hold-menu" role="dialog" aria-modal="true" aria-label={holdMenu.type==='profile'?'Profile controls':holdMenu.type==='reply'?'Reply controls':'Post controls'}>
        {holdMenuContent(holdMenu)}
        <button type="button" className="hold-menu-cancel" autoFocus onClick={()=>setHoldMenu(null)}>Cancel</button>
      </div>
    </div>}
    {actionErrors.length>0&&<div className="action-errors" aria-label="Unsaved actions">{actionErrors.filter(error=>route.page!=='post'||error.target!==post?.id).map(error=><div key={error.id} className="action-error" role="alert"><span>{error.message}</span>{error.retry&&<button type="button" className="text-action" onClick={()=>{setActionErrors(items=>items.filter(item=>item.id!==error.id));error.retry?.();}}>Try again</button>}<button type="button" className="icon-button" aria-label="Dismiss error" onClick={()=>setActionErrors(items=>items.filter(item=>item.id!==error.id))}><X size={16}/></button></div>)}</div>}
    {toast&&<div className="toast" role="status"><Check size={16}/>{toast}<button className="icon-button" aria-label="Dismiss notification" onClick={()=>setToast('')}><X size={15}/></button></div>}
    {composing&&<Dialog close={()=>setComposing(false)}>{composer}</Dialog>}
    {termsAcceptanceRequired&&me&&!['terms','privacy','guidelines','help'].includes(route.page)&&<Dialog wide close={()=>{}} title="Please review Rebur’s updated terms"><p className="dialog-description">Review the updated policies to continue using Rebur.</p><div className="legal-consent"><label><input type="checkbox" checked={termsConsentChecked} onChange={event=>setTermsConsentChecked(event.target.checked)}/>I agree to the Terms of Service and Community Guidelines. I’ve read the Privacy Policy.</label><div><a className="link" href={`${local?'/local':''}/terms`} target="_blank" rel="noreferrer">Read Terms</a><a className="link" href={`${local?'/local':''}/privacy`} target="_blank" rel="noreferrer">Read Privacy Policy</a><a className="link" href={`${local?'/local':''}/guidelines`} target="_blank" rel="noreferrer">Read Guidelines</a></div></div>{termsAcceptanceError&&<p className="form-error" role="alert">{termsAcceptanceError}</p>}<button className="button primary full-width" disabled={!termsConsentChecked} onClick={async()=>{setTermsAcceptanceError('');try{const response=await fetch('/api/auth/terms/accept',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({acceptTerms:true,termsVersion:legalVersion.version})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not save your acceptance.');setTermsAcceptanceRequired(false);setTermsConsentChecked(false);void syncSocial().catch(()=>undefined);void refreshPublicPosts().catch(()=>undefined);setToast('Thank you for reviewing Rebur’s updated terms.');}catch(error){setTermsAcceptanceError(error instanceof Error?error.message:'Could not save your acceptance.');}}}>Accept and continue</button></Dialog>}
    {modal&&<Dialog account={modal.kind==='account'&&!local} label={editPost?'Edit post':undefined} title={editPost?undefined:modal.kind==='account'?'Rebur Beta':modal.kind==='editProfile'?'Edit profile':modal.kind==='disableTwoStep'?'Turn off two-step verification':modal.kind==='edit'?`Edit your ${modal.type}`:modal.kind==='delete'?`Delete this ${modal.type}?`:modal.kind==='report'?(modal.type==='profile'?'Report profile':'Report a contribution'):modal.kind==='repost'?'Repost':'About Rebur'} close={()=>{if(modal.kind==='account'){setComposeAfterAccount(false);}setModal(null);}}>
      {modal.kind==='disableTwoStep'&&<DisableTwoStepForm local={local} onCancel={()=>setModal(null)} onConfirm={async password=>{
        await setTwoStep(false,password);
        setModal(current=>current?.kind==='disableTwoStep'?null:current);
      }}/>}
      {modal.kind==='account'&&<AccountForm data={data} referral={signupReferral} initialMode={modal.id==='signup'?'signup':modal.id==='waitlist'?'waitlist':'login'} onWaitlisted={()=>{setWaitlistSession(true);setData(d=>({...d,current:null}));setTwoStepEnabled(false);}} onWaitlistSessionChange={setWaitlistSession} onWaitlistSignOut={signOut} onGuest={()=>{if(!local&&new URLSearchParams(routerLocation.search).has('waitlist')){const params=new URLSearchParams(routerLocation.search);params.delete('waitlist');navigate({pathname:routerLocation.pathname,search:params.toString()},{replace:true});}setModal(null);setComposeAfterAccount(false);}} onCreate={finishSignIn} onSelect={id=>{setData(d=>({...d,current:id}));setModal(null);if(composeAfterAccount){setComposing(true);setComposeAfterAccount(false);}}}/>}
      {modal.kind==='editProfile'&&me&&<ProfileForm me={me} onSave={saveProfile}/>}
      {editPost&&<EditPostForm key={editPost.id} post={editPost} author={me} dataSaver={preferences.dataSaver}
        onSave={edit=>saveEditedPost(editPost,edit)}/>}
      {modal.kind==='edit'&&modal.type==='reply'&&<EditReplyForm
        text={data.replies.find(reply=>reply.id===modal.id)?.text||''} onSave={text=>saveEditedReply(modal.id!,text)}/>}
      {modal.kind==='repost'&&repostTarget&&<RepostForm post={repostTarget} author={person(repostTarget.author)} reposter={me} onCancel={()=>setModal(null)} onSubmit={async comment=>{const blockedMention=data.people.find(person=>mentionsInText(data,comment).includes(person.id)&&!canMentionUser(data,me!.id,person.id));if(blockedMention){setToast(`@${blockedMention.username} does not allow mentions from your account.`);return;}const original=modal.id!;if(isPublicServer()){
        const pending:Post={id:uid(),author:me!.id,text:comment,topic:'',created:Date.now(),serverBacked:true,audience:getSettings(actions.getSnapshot(),me!.id).postAudience,...(modal.type==='reply'?{quotedReply:original,quotedReplyData:repostTarget as Reply}:{quotedPost:original})};
        setModal(null);submitPost(pending,async signal=>({post:pending,result:await actionRequest(fetch,'/api/posts',{method:'POST',body:JSON.stringify({id:pending.id,text:comment,audience:pending.audience,...(pending.quotedReply?{quotedReply:original}:{quotedPost:original})})},signal)}));
        go('post',pending.id,me!.username,false);return;
      }const id=uid(),created=Date.now();if(modal.type==='reply'&&!toggleReplyRepost(data,original,created,comment,id).posts.some(post=>post.id===id)){setToast('Only replies in public conversations can be reposted.');return;}setData(d=>{const next=modal.type==='reply'?toggleReplyRepost(d,original,created,comment,id):toggleRepost(d,original,created,comment,id);const reposted=next.posts.find(post=>post.id===id);
        if(!reposted)return next;
        const source=modal.type==='reply'?d.replies.find(reply=>reply.id===original):d.posts.find(post=>post.id===original);
        const sourcePost=source&&'post' in source?source.post:original;
        const recipients=source&&canViewPostAudience(next,reposted,source.author)?[source.author]:[];
        const notices=[
          ...makeNotices(next,me!.id,sourcePost,'repost',`${me!.name} reposted your ${modal.type==='reply'?'reply':'post'}.`,recipients,created),
          ...makeNotices(next,me!.id,id,'mention',`${me!.name} mentioned you in a repost.`,mentionsInText(next,comment),created)
        ];
        return {...next,notices:[...next.notices,...notices]};});setModal(null);go('post',id,me?.username);setToast('Your repost is published.');}}/>}
      {modal.kind==='delete'&&<><p className="dialog-description">{modal.type==='post'?'This removes the post and all its replies.':'This removes your reply.'} This cannot be undone.</p><div className="dialog-actions"><button className="button secondary" onClick={()=>setModal(null)}>Keep it</button><button className="button danger" onClick={()=>{if(modal.type==='post'){void deleteOwnPost(modal.id!);return;}void deleteOwnReply(modal.id!);}}>Delete {modal.type}</button></div></>}
      {modal.kind==='report'&&<ReportForm onSubmit={async(category,description)=>{if(local){setData(d=>({...d,reports:[...d.reports,{id:uid(),user:me!.id,target:modal.id!,targetKind:modal.type,reason:`${category}: ${description}`,created:Date.now()}]}));setModal(null);setToast('Test report saved on this browser.');return;}const target=modal,report={id:uid(),user:me!.id,target:target.id,targetKind:target.type,reason:`${category}: ${description}`,created:Date.now()};
        const attempt=()=>void actions.run({key:'report:'+report.id,apply:current=>({...current,reports:[...current.reports.filter(item=>item.id!==report.id),report]}),send:signal=>actionRequest(fetch,'/api/reports',{method:'POST',body:JSON.stringify({targetKind:target.type,targetId:target.id,category,description})},signal),failure:error=>failed(error,attempt)});
        setModal(null);attempt();}}/>}

      {modal.kind==='about'&&<div className="prose"><p>Find posts and profiles, follow accounts, and share updates with text, images, and video. Reply to posts, save them for later, and decide who can follow you.</p><div className="about-principles"><span><Search/>Search public posts and profiles.</span><span><Users/>Follow accounts and join conversations.</span><span><Compass/>Set your account to public or private.</span></div><p>Search results are ordered by relevance. Follower counts do not affect search ranking.</p></div>}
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

type AccountFormProps={data:Data;referral:string;onCreate:(p:Person,twoStepEnabled?:boolean,postAudience?:PostAudience)=>void|Promise<void>;onSelect:(id:string)=>void;initialMode?:'signup'|'login'|'waitlist';onWaitlisted:()=>void;onWaitlistSessionChange:(active:boolean)=>void;onWaitlistSignOut:()=>Promise<void>;onGuest:()=>void};
function AccountForm(props:AccountFormProps) {
  return isLocalMode()?<LocalAccountForm data={props.data} onCreate={props.onCreate} onSelect={props.onSelect}/>:<ServerAccountForm {...props}/>;
}
function ServerAccountForm({data,referral,onCreate,initialMode='login',onGuest,onWaitlisted,onWaitlistSessionChange,onWaitlistSignOut}:AccountFormProps) {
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
function EditReplyForm({text,onSave}:{text:string;onSave:(text:string)=>void}) {
  const [value,setValue]=useState(text);
  const valid=!!value.trim();
  return <form className="stack-form notes-composer edit-composer" onSubmit={event=>{event.preventDefault();if(valid)onSave(value.trim());}}>
    <textarea aria-label="Edit reply" autoFocus value={value} onChange={event=>setValue(event.target.value)} rows={8} maxLength={3000} required/>
    <div className="edit-composer-bottom"><button className="button primary" disabled={!valid}>Save changes</button></div>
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
type DiscoveryResult=ReturnType<typeof useDiscovery>;
function DiscoveryControls({result,search=false,library=false}:{result:DiscoveryResult;search?:boolean;library?:boolean}){
  const moreRef=useRef<HTMLButtonElement>(null);
  const loadMoreRef=useRef(result.loadMore);loadMoreRef.current=result.loadMore;
  const canAutoLoad=result.hasMore&&!result.error&&!result.loading;
  useEffect(()=>{
    const button=moreRef.current;
    if(!button||!canAutoLoad||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))loadMoreRef.current();},{rootMargin:'800px 0px'});
    observer.observe(button);
    return()=>observer.disconnect();
  },[canAutoLoad]);
  return <div className="discovery-controls">
    {result.loading&&<p role="status">{search?'Searching conversations…':library?'Loading your library…':'Loading posts…'}</p>}
    {result.error&&<div role="alert"><p>{result.error}</p><button className="button secondary small-button" onClick={result.retry}>Try again</button></div>}
    {result.hasMore&&!result.error&&<button ref={moreRef} className="button secondary" disabled={result.loading} onClick={result.loadMore}>
      Load more {search?'results':library?'items':'posts'}
    </button>}
  </div>;
}

function FeedSkeleton(){
  return <div className="feed-skeleton" role="status" aria-label="Loading posts">{[0,1,2].map(row=><div className="feed-skeleton-row" key={row} aria-hidden="true"><span className="feed-skeleton-avatar"/><span className="feed-skeleton-lines"><span/><span/><span/></span></div>)}</div>;
}

function ProfileContributions({data,profile,discovery,submittedPostIds,readRevision,onContent,postCard,replyCard,libraryReplyCard,empty}:{
  data:Data;
  profile:Person;
  discovery:DiscoveryResult;
  submittedPostIds:string[];
  readRevision:()=>number;
  onContent:(payload:unknown)=>void;
  postCard:(post:Post)=>ReactNode;
  replyCard:(post:Post,reply:Reply)=>ReactNode;
  libraryReplyCard:(post:Post,reply:Reply,kind:'liked'|'saved')=>ReactNode;
  empty:(title:string,body:string,icon?:ReactNode)=>ReactNode;
}){
  const [tab,setTab]=useState<'posts'|'reposts'|'replies'|'library'>('posts');
  const [filter,setFilter]=useState<'all'|'public'|'friends'|'private'>('all');
  const [library,setLibrary]=useState<'liked'|'saved'>('liked');
  const owner=data.current===profile.id;
  const inLibrary=owner&&tab==='library';
  const audience=owner&&tab==='posts'&&filter!=='all'?
    {public:'everyone',friends:'followers',private:'private'}[filter] as PostAudience:undefined;
  const filteredDiscovery=useDiscovery({
    page:inLibrary?library:audience?'profile':'',query:'',viewer:data.current,
    authorId:audience?profile.id:undefined,audience,onContent,readRevision,
  });
  const activeDiscovery=inLibrary||audience?filteredDiscovery:discovery;
  const hasMediaInProgress=owner&&data.posts.some(post=>post.author===profile.id&&post.publicationState==='held'&&post.attachments?.some(attachment=>['requested','uploaded','processing'].includes(attachment.state||'')||['queued','running','retry'].includes(attachment.processingJobState||'')));
  const refreshRef=useRef(activeDiscovery.refresh);refreshRef.current=activeDiscovery.refresh;
  useEffect(()=>{if(!hasMediaInProgress)return;const timer=window.setInterval(()=>refreshRef.current(),6000);return()=>window.clearInterval(timer);},[hasMediaInProgress]);
  const contributions=(ids:string[]|null)=>{
    const loaded=ids&&new Set([...ids,...submittedPostIds]);
    return data.posts.filter(post=>post.author===profile.id&&(owner||!post.audience||post.audience==='everyone')&&
      (!loaded||loaded.has(post.id)||post.delivery)).sort((a,b)=>b.created-a.created);
  };
  const items=contributions(discovery.ids);
  const posts=items.filter(post=>!post.quotedPost&&!post.quotedReply);
  const reposts=items.filter(post=>post.quotedPost||post.quotedReply);
  const filteredPosts=audience?contributions(filteredDiscovery.ids).filter(post=>
    !post.quotedPost&&!post.quotedReply&&(post.audience||'everyone')===audience):posts;
  const visiblePosts=new Map(data.posts.map(post=>[post.id,post]));
  const replies=data.replies.flatMap(reply=>{
    if(reply.parent||reply.author!==profile.id)return [];
    const post=visiblePosts.get(reply.post);
    return post?[{post,reply}]:[];
  });
  const showEmpty=!activeDiscovery.loading&&!activeDiscovery.error;
  const libraryItems=inLibrary?(library==='liked'?likedContributions(data,profile.id):savedContributions(data,profile.id)):[];
  return <>
    <div className="profile-tabs" role="tablist" aria-label="Profile contributions">
      <button role="tab" aria-selected={tab==='posts'} onClick={()=>setTab('posts')}>Posts <span>{posts.length}</span></button>
      <button role="tab" aria-selected={tab==='reposts'} onClick={()=>setTab('reposts')}>Reposts <span>{reposts.length}</span></button>
      <button role="tab" aria-selected={tab==='replies'} onClick={()=>setTab('replies')}>Replies <span>{replies.length}</span></button>
      {owner&&<button role="tab" aria-selected={inLibrary} onClick={()=>setTab('library')}>Library</button>}
    </div>
    <div role="tabpanel" aria-label={inLibrary?'Library':tab}>
      {tab==='posts'&&<>
        {owner&&<div className="profile-subtabs" role="group" aria-label="Post visibility">
          <button type="button" aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>All</button>
          <button type="button" aria-pressed={filter==='public'} onClick={()=>setFilter('public')}>Public</button>
          <button type="button" aria-pressed={filter==='friends'} onClick={()=>setFilter('friends')}>Friends</button>
          <button type="button" aria-pressed={filter==='private'} onClick={()=>setFilter('private')}>Private</button>
        </div>}
        {owner&&filter==='friends'&&<p className="profile-subtab-note">Visible to people you follow who follow you back.</p>}
        {owner&&filter==='private'&&<p className="profile-subtab-note">Only you can see these posts.</p>}
        {filteredPosts.length?filteredPosts.map(postCard):showEmpty&&empty(
          filter==='public'?'No public posts yet.':filter==='friends'?'No friends-only posts yet.':filter==='private'?'No private posts yet.':'No posts yet.',
          owner?'Posts you publish will appear here.':'Public posts from this profile will appear here.',
        )}
      </>}
      {tab==='reposts'&&(reposts.length?reposts.map(postCard):showEmpty&&empty('No reposts yet.',owner?'Posts you repost will appear here.':'Reposts from this profile will appear here.'))}
      {tab==='replies'&&(replies.length?replies.map(({post,reply})=>replyCard(post,reply)):showEmpty&&empty('No replies yet.',owner?'Replies you write will appear here.':'Replies from this profile will appear here.'))}
      {inLibrary&&<>
        <div className="profile-subtabs" role="group" aria-label="Library filters">
          <button type="button" aria-pressed={library==='liked'} onClick={()=>setLibrary('liked')}>Liked</button>
          <button type="button" aria-pressed={library==='saved'} onClick={()=>setLibrary('saved')}>Saved</button>
        </div>
        {libraryItems.length?libraryItems.map(item=>item.kind==='post'?postCard(item.post):libraryReplyCard(item.post,item.reply,library)):
          showEmpty&&empty(library==='liked'?'Nothing liked yet.':'Nothing saved yet.',
            library==='liked'?'Posts and replies you like will appear here.':'Save posts and replies to find them here.',
            library==='liked'?<ThumbsUp size={25}/>:<Bookmark size={25}/>)
        }
      </>}
      <DiscoveryControls result={activeDiscovery} library={inLibrary}/>
    </div>
  </>;
}
