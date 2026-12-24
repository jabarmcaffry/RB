import type { ReactNode } from 'react';
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration, useLoaderData, useRouteError, useRouteLoaderData, type LoaderFunctionArgs } from 'react-router';
import {AdminDashboard} from '../features/admin/AdminDashboard';
import '../shared/ui/theme-tokens.css';
import './styles/global.css';
import './styles/navigation.css';
import '../shared/ui/notices.css';
import '../shared/ui/polish.css';
import {THEME_BOOT_SCRIPT} from '../shared/ui/theme';
import {PageBar} from '../shared/ui/PageBar';
import {isLocalPath,LOCAL_TESTING_ENABLED} from '../shared/runtime/app-mode';

export function links() {
  return [
    { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' },
    { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg', sizes: 'any' },
  ];
}

export function meta() {
  return [
    { title: 'Rebur' },
    { name: 'description', content: 'Search and share information with people around the world, from everyday experiences to discussions on any topic.' },
  ];
}

export function loader({request}:LoaderFunctionArgs) {
  return {isAdmin:new URL(request.url).hostname.toLowerCase()==='admin.rebur.co',nonce:request.headers.get('x-rebur-csp-nonce')||undefined};
}

export function Layout({ children }: { children: ReactNode }) {
  const nonce=useRouteLoaderData<typeof loader>('root')?.nonce;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#ffffff" suppressHydrationWarning />
        <meta name="color-scheme" content="light dark" />
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{__html:THEME_BOOT_SCRIPT}} />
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
  const {isAdmin}=useLoaderData<typeof loader>();
  return isAdmin?<AdminDashboard/>:<Outlet />;
}

export function ErrorBoundary() {
  const error = useRouteError();
  const heading = isRouteErrorResponse(error) && error.status === 404 ? 'Page not found' : 'Could not load Rebur';
  const back=()=>{if(window.history.state?.idx>0&&window.history.state?.usr?.reburCanGoBack)window.history.back();else window.location.assign(LOCAL_TESTING_ENABLED&&isLocalPath(window.location.pathname)?'/local':'/');};
  return <div className="app focus-app"><PageBar title={heading} onBack={back}/><main><section className="narrow-content"><h1>{heading}</h1><p>Try reloading the page.</p></section></main></div>;
}
