import test from 'node:test';
import assert from 'node:assert/strict';
import { matchRoutes, type RouteObject } from 'react-router';
import routes from './routes';
import { readRoute, routeHref } from './navigation';
import { seed } from './model';

test('framework routes render the app at the root and every existing deep link', () => {
  const frameworkRoutes: RouteObject[] = [{
    id: 'root', path: '',
    children: routes.map(({ id, path, index }) => index ? { id, index: true } : { id, path }),
  }];
  for (const path of ['/', '/search', '/for-you', '/following', '/saved', '/@maya', '/@maya/p/example', '/p/example', '/profile/maya', '/unknown', '/local', '/local/search', '/local/@maya/p/example', '/local/settings/security']) {
    const matches = matchRoutes(frameworkRoutes, path);
    assert.equal(routes.find(route => route.id === matches?.at(-1)?.route.id)?.file, 'App.tsx', path);
    assert.equal(matches?.at(-1)?.route.id, path === '/' ? 'home' : 'app', path);
  }
});


test('post URLs use p and reject the retired post paths', () => {
  const at = (pathname: string, hash = '') => readRoute(seed, { pathname, search: '', hash });
  assert.deepEqual(at('/@maya/p/example'), { page: 'post', value: 'example', username: 'maya' });
  assert.deepEqual(at('/p/example'), { page: 'post', value: 'example' });
  assert.equal(routeHref(seed, { page: 'post', value: 'example', username: 'maya' }), '/@maya/p/example');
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
