import test from 'node:test';
import assert from 'node:assert/strict';
import { matchRoutes, type RouteObject } from 'react-router';
import routes from './routes';

test('framework routes render the app at the root and every existing deep link', () => {
  const frameworkRoutes: RouteObject[] = [{
    id: 'root', path: '',
    children: routes.map(({ id, path, index }) => index ? { id, index: true } : { id, path }),
  }];
  for (const path of ['/', '/search', '/for-you', '/following', '/saved', '/@maya', '/@maya/post/example', '/post/example', '/profile/maya', '/unknown']) {
    const matches = matchRoutes(frameworkRoutes, path);
    assert.equal(routes.find(route => route.id === matches?.at(-1)?.route.id)?.file, 'App.tsx', path);
    assert.equal(matches?.at(-1)?.route.id, path === '/' ? 'home' : 'app', path);
  }
});
