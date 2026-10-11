import { index, route, type RouteConfig } from '@react-router/dev/routes';

// Reuse the same app component for the index and deep links to preserve local state.
export default [
  index('App.tsx', { id: 'home' }),
  route('*', 'App.tsx', { id: 'app' }),
] satisfies RouteConfig;
