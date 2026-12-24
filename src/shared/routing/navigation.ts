import {isLocalPath, LOCAL_PREFIX} from '../runtime/app-mode';
import type { Data } from '../../domain/model';
import {getSettings} from '../../domain/settings';
import {canonicalPostPath} from './post-url.mjs';

export type Route = { page: string; value: string; username?: string; replyId?:string };
const routePages=new Set(['home','for-you','following','search','profile','post','notifications','messages','settings','analytics','terms','privacy','guidelines','help','reb']);
const publicPostId=/^[0-9A-Za-z]{10}$/;
const internalPostId=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function homepagePreference(data: Data, account = data.current) {
  return account ? data.preferences?.[account] || 'for-you' : 'home';
}

export function defaultTab(data: Data) {
  const tab = homepagePreference(data);
  return tab === 'following' || tab === 'for-you' && getSettings(data).followingFeed ? 'following' : tab;
}

// A guest Search entry needs a stable URL before its account-dependent root changes.
export function guestSearchHref(data: Data, location: { pathname: string; search: string; hash: string }) {
  if (data.current || location.pathname !== '/' || location.hash) return null;
  const params = new URLSearchParams(location.search);
  params.delete('waitlist');
  return params.size ? '/search?' + params.toString() : '/search';
}

export function readRoute(data: Data, location: { pathname: string; search: string; hash: string }): Route {
  try {
    if (location.hash) {
      const [page = 'home', ...rest] = location.hash.slice(1).split('/');
      const target=page||'home';
      return { page: page==='post'||!routePages.has(target)?'not-found':target, value: decodeURIComponent(rest.join('/')) };
    }
    const local=isLocalPath(location.pathname);
    const pathname = local ? location.pathname.slice(LOCAL_PREFIX.length) || '/' : location.pathname;
    const path = pathname.replace(/\/+$/, '') || '/';
    if (path === '/') return { page: defaultTab(data), value: '' };
    if (path === '/404') return { page: 'not-found', value: new URLSearchParams(location.search).get('from') || '' };
    if (path === '/search') {
      const value = new URLSearchParams(location.search).get('q') || '';
      return { page: value.trim() ? 'search' : 'home', value };
    }
    const [page, ...parts] = path.slice(1).split('/').map(part => decodeURIComponent(part));
    const params=new URLSearchParams(location.search);
    const replyId=params.get('r')||undefined;
    if(page==='settings'&&parts[0]==='support')return {page:'not-found',value:''};
    if (page.startsWith('@')) {
      const username = page.slice(1);
      if (!parts.length) return { page: 'profile', value: username };
      return parts[0]==='p'&&parts.length>=2&&parts.length<=3&&(publicPostId.test(parts[1])||local&&internalPostId.test(parts[1]))
        ?{page:'post',value:parts[1],username,...(replyId?{replyId}:{})}
        :{page:'not-found',value:''};
    }
    return { page: page==='post'||!routePages.has(page)?'not-found':page, value: parts.join('/') };
  } catch {
    return { page: 'not-found', value: '' };
  }
}

export function routeHref(data: Data, target: Route, basePath = ''): string {
  if(target.page==='saved')return notFoundHref({pathname:basePath?`${basePath}/saved`:'/saved'});
  const href = publicRouteHref(data, target, isLocalPath(basePath));
  return basePath + (href === '/' ? '' : href) || '/';
}

export function notFoundHref(location:{pathname:string;search?:string;hash?:string}){
  const prefix=isLocalPath(location.pathname)?LOCAL_PREFIX:'';
  const from=`${location.pathname}${location.search||''}${location.hash||''}`;
  return `${prefix}/404?from=${encodeURIComponent(from)}`;
}

export function notFoundDisplayUrl(value:string,origin:string){
  const attempted=value||'/';
  try{
    const url=new URL(attempted,origin);
    return url.protocol==='http:'||url.protocol==='https:'?url.href:attempted;
  }catch{return attempted;}
}

export function normalizeRouteDataUrl(url:URL){
  const normalized=new URL(url);
  if(normalized.pathname.endsWith('/_.data'))normalized.pathname=normalized.pathname.slice(0,-6);
  else if(normalized.pathname.endsWith('.data'))normalized.pathname=normalized.pathname.slice(0,-5)||'/';
  const searchParams=new URLSearchParams(normalized.search);
  searchParams.delete('_routes');
  normalized.search=searchParams.size?`?${searchParams}`:'';
  return normalized;
}

function publicRouteHref(data: Data, target: Route, local=false): string {
  const { value } = target;
  const page=target.page;
  if (page === 'home' || page === 'for-you' || page === 'following') {
    return page === defaultTab(data) ? '/' : page === 'home' ? '/search' : `/${page}`;
  }
  if (page === 'search') return value.trim() ? `/search?q=${encodeURIComponent(value)}` : '/search';
  if (page === 'profile') return `/@${encodeURIComponent(value.replace(/^@/, ''))}`;
  if (page === 'post') {
    const post = data.posts.find(post => post.id === value||post.shortId===value);
    const username = data.people.find(person => person.id === post?.author)?.username || target.username;
    // Public IDs remain stable; the username and slug are canonical description only.
    return canonicalPostPath({...post,id:post?.shortId||post?.id||value,username:username||'',text:post?.text||''},target.replyId,data.replies,local);
  }
  return `/${page}${value ? `/${encodeURIComponent(value)}` : ''}`;
}
