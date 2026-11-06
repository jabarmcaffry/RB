// Deployed builds opt in explicitly. Unknown deployment names fail closed.
export function localTestingEnabled(environment = {}, development = false) {
  const deployment = environment.REBUR_DEPLOY_ENV;
  return deployment ? ['development', 'preview'].includes(deployment) : development;
}

export function rejectLocalTesting(request, response, enabled) {
  if (enabled) return false;
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname).replaceAll('\\', '/').replace(/\/{2,}/g, '/');
  } catch { return false; }
  if (!/^\/local(?:\/|$)/i.test(pathname)) return false;
  response.writeHead(404, {'content-type':'text/plain; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff'});
  response.end(request.method === 'HEAD' ? undefined : 'Page not found');
  return true;
}
