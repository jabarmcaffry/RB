import test from 'node:test';
import assert from 'node:assert/strict';
import { matchRoutes, type RouteObject } from 'react-router';
import routes from './routes';
import { notFoundDisplayUrl, notFoundHref, normalizeRouteDataUrl, readRoute, routeHref } from '../shared/routing/navigation';
import { seed } from '../domain/model';

test('framework routes render the app at the root and every existing deep link', () => {
  const frameworkRoutes: RouteObject[] = [{
    id: 'root', path: '',
    children: routes.map(({ id, path, index }) => index ? { id, index: true } : { id, path }),
  }];
  for (const path of ['/', '/search', '/for-you', '/following', '/@maya', '/@maya/p/example', '/p/example', '/profile/maya', '/help', '/guidelines', '/terms', '/privacy', '/unknown', '/local', '/local/search', '/local/@maya/p/example', '/local/settings/security', '/local/help']) {
    const matches = matchRoutes(frameworkRoutes, path);
    assert.equal(routes.find(route => route.id === matches?.at(-1)?.route.id)?.file, 'App.tsx', path);
    assert.equal(matches?.at(-1)?.route.id, path === '/' ? 'home' : 'app', path);
  }
});

test('the public information pages use the short canonical URLs',()=>{
  const at=(pathname:string)=>readRoute(seed,{pathname,search:'',hash:''});
  assert.deepEqual(at('/terms'),{page:'terms',value:''});
  assert.deepEqual(at('/privacy'),{page:'privacy',value:''});
  assert.deepEqual(at('/guidelines'),{page:'guidelines',value:''});
  assert.deepEqual(at('/help'),{page:'help',value:''});
  for(const oldPath of ['/terms-of-service','/privacy-policy','/community-guidelines','/support','/contact','/settings/support']){
    assert.equal(at(oldPath).page,'not-found',oldPath);
  }
  assert.equal(routeHref(seed,{page:'terms',value:''}),'/terms');
  assert.equal(routeHref(seed,{page:'privacy',value:''}),'/privacy');
  assert.equal(routeHref(seed,{page:'guidelines',value:''}),'/guidelines');
  assert.equal(routeHref(seed,{page:'help',value:''},'/local'),'/local/help');
  assert.equal(routeHref(seed,{page:'guidelines',value:''},'/local'),'/local/guidelines');
});


test('public post URLs require a short ID and reject retired UUID and shorthand paths', () => {
  const at = (pathname: string, hash = '') => readRoute(seed, { pathname, search: '', hash });
  assert.deepEqual(at('/@maya/p/ab123456XY/a-descriptive-slug'), { page: 'post', value: 'ab123456XY', username: 'maya' });
  assert.equal(at('/@maya/p/12345678-1234-4234-8234-123456789abc').page, 'not-found');
  assert.equal(at('/p/example').page, 'not-found');
  assert.equal(routeHref(seed, { page: 'post', value: 'ab123456XY', username: 'maya' }), '/@maya/p/ab123456XY');
  assert.equal(at('/@maya/post/example').page, 'not-found');
  assert.equal(at('/post/example').page, 'not-found');
  assert.equal(at('/', '#post/example').page, 'not-found');
  assert.deepEqual(at('/@maya'), { page: 'profile', value: 'maya' });
});

test('admin URLs are not part of the public product routes',()=>{
  const at=(pathname:string)=>readRoute(seed,{pathname,search:'',hash:''});
  assert.deepEqual(at('/admin'),{page:'not-found',value:''});
  assert.deepEqual(at('/admin/queue'),{page:'not-found',value:'queue'});
});

test('the retired standalone saved route resolves to not found',()=>{
  const at=(pathname:string,hash='')=>readRoute(seed,{pathname,search:'',hash});
  assert.deepEqual(at('/saved'),{page:'not-found',value:''});
  assert.deepEqual(at('/','#saved'),{page:'not-found',value:''});
  assert.equal(routeHref(seed,{page:'saved',value:''}),'/404?from=%2Fsaved');
});

test('not-found routes use the canonical URL and retain the attempted address',()=>{
  assert.deepEqual(readRoute(seed,{pathname:'/missing',search:'',hash:''}),{page:'not-found',value:''});
  assert.deepEqual(readRoute(seed,{pathname:'/bad%ZZ',search:'',hash:''}),{page:'not-found',value:''});
  assert.equal(notFoundHref({pathname:'/missing/page',search:'?q=repair'}),'/404?from=%2Fmissing%2Fpage%3Fq%3Drepair');
  assert.equal(notFoundHref({pathname:'/local/missing',search:'?q=repair'}),'/local/404?from=%2Flocal%2Fmissing%3Fq%3Drepair');
  assert.deepEqual(readRoute(seed,{pathname:'/404',search:'?from=%2Fmissing%2Fpage%3Fq%3Drepair',hash:''}),{page:'not-found',value:'/missing/page?q=repair'});
  assert.equal(notFoundDisplayUrl('/missing/page?q=repair','https://www.rebur.net'),'https://www.rebur.net/missing/page?q=repair');
  assert.equal(notFoundDisplayUrl('https://outside.example/path?q=repair#top','https://www.rebur.net'),'https://outside.example/path?q=repair#top');
  assert.equal(notFoundDisplayUrl('javascript:alert(1)','https://www.rebur.net'),'javascript:alert(1)');
});

test('React Router data URLs resolve to their matching application routes',()=>{
  const url=normalizeRouteDataUrl(new URL('https://www.rebur.net/search.data?q=test'));
  assert.equal(url.pathname,'/search');
  assert.equal(url.search,'?q=test');
  assert.deepEqual(readRoute(seed,{pathname:url.pathname,search:url.search,hash:''}),{page:'search',value:'test'});
  assert.equal(normalizeRouteDataUrl(new URL('https://www.rebur.net/404.data')).pathname,'/404');
  const rootUrl=normalizeRouteDataUrl(new URL('https://www.rebur.net/_.data?_routes=root'));
  assert.equal(rootUrl.pathname,'/');
  assert.equal(rootUrl.search,'');
});
