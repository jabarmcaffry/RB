import type { ReactNode } from 'react';
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteError } from 'react-router';
import './styles.css';
import './navigation.css';

export function links() {
  return [{ rel: 'icon', type: 'image/svg+xml', href: '/logo.svg' }];
}

export function meta() {
  return [
    { title: 'Rebur — Discover what people think.' },
    { name: 'description', content: 'Rebur. Discover what people think. A simple place to search, share, and explore human perspectives.' },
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
  return <main className="narrow-content"><h1>{heading}</h1><p>Try reloading the page.</p><button className="back-link" onClick={()=>{if(window.history.state?.idx>0)window.history.back();else window.location.assign('/');}}>Back</button></main>;
}
