import {useCallback,useEffect,useRef,useState} from 'react';
import {appFetch,isPublicServer} from '../../shared/runtime/app-mode';
import type {PostAudience} from '../../domain/settings';
import {getTurnstileToken} from '../../shared/security/turnstile';

type PageState={key:string;ids:string[];nextCursor:string|null;loading:boolean;error:string};

export function useDiscovery({page,query,viewer,authorId,audience,onContent,readRevision,initialPayload,initialKey,turnstileMountRef}:{page:string;query:string;authorId?:string;audience?:PostAudience;viewer:string|null;onContent:(payload:unknown)=>void;readRevision?:()=>number;initialPayload?:any;initialKey?:string;turnstileMountRef?:{current:HTMLElement|null}}) {
  const library=page==='saved'||page==='liked';
  const enabled=(isPublicServer()||initialKey!==undefined)&&(page==='for-you'||page==='following'||page==='search'&&!query.startsWith('@')||page==='profile'&&!!authorId||library&&!!viewer);
  const key=JSON.stringify([page,page==='search'?query:'',viewer,authorId,audience]);
  const initialMatches=enabled&&initialKey===key&&Array.isArray(initialPayload?.posts);
  const initialState:PageState=initialMatches?{key,ids:[...new Set<string>(initialPayload.posts.map((post:{id:string})=>post.id))],nextCursor:initialPayload.nextCursor||null,loading:false,error:''}:{key:'',ids:[],nextCursor:null,loading:false,error:''};
  const [state,setState]=useState<PageState>(initialState);
  const initialAppliedKey=useRef(initialMatches?key:null);
  const onContentRef=useRef(onContent);onContentRef.current=onContent;
  const revisionRef=useRef(readRevision);revisionRef.current=readRevision;
  const requestRef=useRef<{key:string;controller:AbortController;loading:boolean}|null>(null);

  const request=useCallback(async(cursor:string|null)=>{
    if(!enabled)return;
    const previous=requestRef.current;
    if(previous?.key===key&&previous.loading)return;
    previous?.controller.abort();
    const active={key,controller:new AbortController(),loading:true};requestRef.current=active;
    setState(current=>({key,ids:cursor&&current.key===key?current.ids:[],nextCursor:cursor,loading:true,error:''}));
    try{
      const params=new URLSearchParams({limit:page==='search'?'30':'100'});
      if(page==='search')params.set('q',query);
      if(page==='following')params.set('feed','following');
      if(library)params.set(page,'1');
      if(page==='profile'&&authorId)params.set('author',authorId);
      if(page==='profile'&&audience)params.set('audience',audience);
      if(cursor)params.set('cursor',cursor);
      const revision=revisionRef.current?.();
      const token=page==='search'&&query.trim()?await getTurnstileToken('search',active.controller.signal,turnstileMountRef?.current):null;
      const response=await appFetch(`/api/posts?${params}`,{credentials:'same-origin',signal:active.controller.signal,headers:token?{'cf-turnstile-response':token}:undefined});
      const payload=await response.json();
      // A missing discovery route is an empty search result to the person using
      // Search. Do not mask actual feed, profile, or library loading failures.
      if(response.status===404&&page==='search'){
        if(requestRef.current!==active||active.controller.signal.aborted)return;
        setState({key,ids:[],nextCursor:null,loading:false,error:''});
        return;
      }
      if(!response.ok)throw new Error(payload.error||'Could not load posts.');
      if(requestRef.current!==active||active.controller.signal.aborted)return;
      if(revision!==revisionRef.current?.()){active.loading=false;void request(cursor);return;}
      onContentRef.current(payload);
      setState(current=>({key,ids:[...new Set([...(cursor&&current.key===key?current.ids:[]),...(payload.posts||[]).map((post:{id:string})=>post.id)])],nextCursor:payload.nextCursor||null,loading:false,error:''}));
    }catch(error){
      if(active.controller.signal.aborted||requestRef.current!==active)return;
      setState(current=>({...current,key,loading:false,error:error instanceof Error?error.message:'Could not load posts.'}));
    }finally{active.loading=false;}
  },[enabled,key,page,query,authorId,audience,library,turnstileMountRef]);

  useEffect(()=>{
    if(!enabled){requestRef.current?.controller.abort();requestRef.current=null;return;}
    if(initialMatches&&initialAppliedKey.current!==key){
      requestRef.current?.controller.abort();
      initialAppliedKey.current=key;
      onContentRef.current(initialPayload);
      setState({key,ids:[...new Set<string>(initialPayload.posts.map((post:{id:string})=>post.id))],nextCursor:initialPayload.nextCursor||null,loading:false,error:''});
      return;
    }
    if(initialMatches&&initialAppliedKey.current===key)return;
    void request(null);
    return()=>{requestRef.current?.controller.abort();requestRef.current=null;};
  },[enabled,key,request,initialMatches,initialPayload]);

  const current=state.key===key?state:{key,ids:[],nextCursor:null,loading:false,error:''};
  const refresh=useCallback(()=>void request(null),[request]);
  return {ids:enabled?current.ids:null,loading:enabled&&current.loading,error:enabled?current.error:'',hasMore:enabled&&!!current.nextCursor,
    loadMore:()=>void request(current.nextCursor),retry:()=>void request(current.ids.length?current.nextCursor:null),refresh};
}
