import type { ReactNode } from 'react';
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteError } from 'react-router';
import './styles.css';
import './navigation.css';
import {PageBar} from './PageBar';
import {isLocalPath,LOCAL_TESTING_ENABLED} from './app-mode';

export function links() {
  return [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }];
}

export function meta() {
  return [
    { title: 'Rebur' },
    { name: 'description', content: 'Search and share information with people around the world, from everyday experiences to discussions on any topic.' },
  ];
}

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#ffffff" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export function HydrateFallback() {
  return <main className="narrow-content" aria-busy="true"><p role="status">Loading Rebur…</p><noscript>Enable JavaScript to search and join discussions on Rebur.</noscript></main>;
}

export default function Root() {
  return <Outlet />;
}

export function ErrorBoundary() {
  const error = useRouteError();
  const heading = isRouteErrorResponse(error) && error.status === 404 ? 'Page not found' : 'Could not load Rebur';
  const back=()=>{if(window.history.state?.idx>0&&window.history.state?.usr?.reburCanGoBack)window.history.back();else window.location.assign(LOCAL_TESTING_ENABLED&&isLocalPath(window.location.pathname)?'/local':'/');};
  return <div className="app focus-app"><PageBar title={heading} onBack={back}/><main><section className="narrow-content"><h1>{heading}</h1><p>Try reloading the page.</p></section></main></div>;
}
