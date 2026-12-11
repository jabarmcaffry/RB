import {handlePublicAccount} from '../../server/http/public-api/account.mjs';
import {handlePublicAuth} from '../../server/http/public-api/auth.mjs';
import {handlePublicNotifications} from '../../server/http/public-api/notifications.mjs';
import {listPublicPosts} from '../../server/http/public-api/posts.mjs';
import {handlePublicSocial} from '../../server/http/public-api/social.mjs';
import {handlePublicState} from '../../server/http/public-api/state.mjs';
import {emptyData} from '../domain/model';
import {readRoute} from '../shared/routing/navigation';
import {redirect} from 'react-router';
import {canonicalPostPath} from '../shared/routing/post-url.mjs';

type RoutePayload={
  session?:any;
  sessionError?:{message:string;code?:string};
  accountState?:any;
  social?:any;
  profile?:any;
  profiles?:any;
  content?:any;
  notifications?:any;
  deletion?:{requestedAt:string;scheduledFor:string}|null;
  contentKey?:string;
};

function serverRequest(incoming:Request,path:string){
  const origin=process.env.PUBLIC_APP_ORIGIN||new URL(incoming.url).origin;
  const headers=new Headers();
  for(const name of ['cookie','user-agent','x-forwarded-for','x-real-ip','cf-connecting-ip']){const value=incoming.headers.get(name);if(value)headers.set(name,value);}
  return new Request(new URL(path,origin),{headers});
}

async function responseJson(response:Response,allowMissing=false){
  let payload:any={};
  try{payload=await response.json();}catch{}
  if(response.ok)return payload;
  if(allowMissing&&response.status===404)return null;
  const error=Object.assign(new Error(payload.error||`Could not load ${new URL(response.url||'https://rebur.invalid').pathname}.`),{status:response.status,code:payload.code});
  throw error;
}

async function invoke(incoming:Request,path:string,handler:(request:Request,url:URL)=>Promise<Response>,allowMissing=false){
  const request=serverRequest(incoming,path),url=new URL(request.url);
  return responseJson(await handler(request,url),allowMissing);
}

export async function loadRouteData(request:Request):Promise<RoutePayload>{
  const payload:RoutePayload={};
  try{
    payload.session=await invoke(request,'/api/auth/session',handlePublicAuth);
  }catch(error:any){
    if(error?.status===401)payload.session=null;
    else if(error?.status>=400&&error?.status<500)payload.sessionError={message:error.message||'Account session is unavailable.',code:error.code};
    else throw error;
  }
  const user=payload.session?.user;
  const accepted=user?.termsAccepted===true;
  const route=readRoute(emptyData(),new URL(request.url));
  if(route.page==='home'&&new URL(request.url).pathname==='/'){
    const home=payload.session?.homePreferences;
    if(home?.homepage==='following'||home?.homepage==='for-you'&&home?.followingFeed===true)route.page='following';
    else if(home?.homepage==='for-you')route.page='for-you';
  }
  if(route.page==='profile'&&route.value){
    payload.profile=await invoke(request,`/api/profiles/${encodeURIComponent(route.value)}`,handlePublicSocial,true);
  }
  const tasks:Promise<void>[]=[];
  if(user&&accepted){
    tasks.push(invoke(request,'/api/account/state',apiRequest=>handlePublicState(apiRequest)).then(value=>{payload.accountState=value;}));
    tasks.push(invoke(request,'/api/social',handlePublicSocial).then(value=>{payload.social=value;}) as Promise<void>);
    tasks.push(invoke(request,'/api/notifications?limit=100',handlePublicNotifications).then(value=>{payload.notifications=value;}) as Promise<void>);
    if(route.page==='settings'){
      tasks.push(invoke(request,'/api/account/deletion',(apiRequest,url)=>handlePublicAccount(apiRequest,url)).then(value=>{payload.deletion=value.deletion;}) as Promise<void>);
    }
  }
  if(route.page==='search'&&route.value.startsWith('@')){
    tasks.push(invoke(request,`/api/profiles?q=${encodeURIComponent(route.value.slice(1))}`,handlePublicSocial).then(value=>{payload.profiles=value;}) as Promise<void>);
  }else if(['home','for-you','following','post','liked'].includes(route.page)||route.page==='profile'&&payload.profile?.profile?.id){
    const params=new URLSearchParams({limit:route.page==='search'?'30':'100'});
    if(route.page==='following')params.set('feed','following');
    if(route.page==='search')params.set('q',route.value);
    if(route.page==='profile'&&payload.profile?.profile?.id)params.set('author',payload.profile.profile.id);
    if(route.page==='post')params.set('post',route.value);
    if(route.page==='liked')params.set(route.page,'1');
    payload.contentKey=JSON.stringify([route.page,route.page==='search'?route.value:'',user?.id||null,route.page==='profile'?payload.profile?.profile?.id:undefined,undefined]);
    tasks.push(invoke(request,`/api/posts?${params}`,async apiRequest=>listPublicPosts(apiRequest),true).then(value=>{payload.content=value||{posts:[],nextCursor:null};}) as Promise<void>);
  }
  await Promise.all(tasks);
  if(route.page==='post'){
    const post=payload.content?.posts?.find((item:any)=>item.id===route.value||item.short_id===route.value);
    if(post){
      const canonical=canonicalPostPath(post,route.replyId,post.replies||[]);
      const currentUrl=new URL(request.url);
      if(`${currentUrl.pathname}${currentUrl.search}`!==canonical)throw redirect(canonical,{status:301});
    }
  }
  return payload;
}
