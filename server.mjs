import {handlePublicBeta} from './server/features/beta/invitations.mjs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import handler from 'serve-handler';
import { createRequestListener } from '@react-router/node';
import {postIndexingDirective,profileIndexingDirective} from './server/features/seo/indexing.mjs';
import { beginLogin, endSession, resendAdminLoginCode, verifyAdminLoginCode } from './server/features/admin/auth.mjs';
import { handleAdminApi } from './server/http/admin-api.mjs';
import { handlePublicAuth } from './server/http/public-api/auth.mjs';
import { handleInboundEmail } from './server/features/support/inbound-email.mjs';
import { submitReport } from './server/http/public-api/reports.mjs';
import { completePublicUpload, startPublicUpload, publicUploadStatus, resumePublicUpload, retryPublicPostMedia } from './server/http/public-api/media.mjs';
import { readPublicMedia, readPublicMediaHls, readPublicMediaThumbnail, readProfilePhoto } from './server/http/public-api/media-read.mjs';
import { createPublicPost, deletePublicPost, listPublicPosts, updatePublicPost } from './server/http/public-api/posts.mjs';
import { handlePublicSocial } from './server/http/public-api/social.mjs';
import { handlePublicContent } from './server/http/public-api/content.mjs';
import { handlePublicState } from './server/http/public-api/state.mjs';
import { handlePublicNotifications } from './server/http/public-api/notifications.mjs';
import { getPublicPostAnalytics } from './server/http/public-api/analytics.mjs';
import { handlePublicAccount } from './server/http/public-api/account.mjs';
import {publicUploadPause} from './server/features/media/media-policy.mjs';
import {localTestingEnabled,rejectLocalTesting} from './server/features/local-testing/local-testing.mjs';
import {handlePublicSupport} from './server/http/public-api/support.mjs';
import {configureRegionPolicy} from './server/features/privacy/region-policy.mjs';
import {crawlerDirective} from './server/features/seo/crawler-policy.mjs';
import {handlePublicSitemap} from './server/features/seo/sitemaps.mjs';


// Apply versioned schema changes before accepting requests. This also supports
// Render's free tier, which does not provide a separate pre-deploy command.
await import('./scripts/database/migrate.mjs');

// Run media processing with the web service by default, so uploads do not depend
// on a separately provisioned worker. Set MEDIA_WORKER_MODE=external when one is
// already running as a Render Background Worker.
let wakeMediaWorker=()=>{};
if(process.env.MEDIA_WORKER_MODE!=='external'){
  let stopping=false,mediaWorker;
  const startMediaWorker=()=>{mediaWorker=spawn(process.execPath,['--import','tsx',fileURLToPath(new URL('./scripts/workers/media-worker.mjs',import.meta.url))],{stdio:['inherit','inherit','inherit','ipc'],env:process.env});mediaWorker.on('error',error=>console.error('Media worker could not start:',error.message));mediaWorker.on('exit',(code,signal)=>{if(!stopping){if(code!==0)console.error('Media worker exited unexpectedly.',code,signal||'');setTimeout(startMediaWorker,2000).unref();}});};
  const stopMediaWorker=()=>{stopping=true;mediaWorker?.kill('SIGTERM');};
  wakeMediaWorker=()=>{if(mediaWorker?.connected)mediaWorker.send('wake',()=>{});};
  startMediaWorker();process.once('SIGTERM',stopMediaWorker);process.once('SIGINT',stopMediaWorker);
}
if(process.env.ACCOUNT_DELETION_WORKER_MODE!=='external'){
  let stopping=false,deletionWorker;
  const startDeletionWorker=()=>{deletionWorker=spawn(process.execPath,[fileURLToPath(new URL('./scripts/workers/account-deletion-worker.mjs',import.meta.url))],{stdio:'inherit',env:process.env});deletionWorker.on('error',error=>console.error('Account deletion worker could not start:',error.message));deletionWorker.on('exit',(code,signal)=>{if(!stopping){if(code!==0)console.error('Account deletion worker exited unexpectedly.',code,signal||'');setTimeout(startDeletionWorker,2000).unref();}});};
  const stopDeletionWorker=()=>{stopping=true;deletionWorker?.kill('SIGTERM');};
  startDeletionWorker();process.once('SIGTERM',stopDeletionWorker);process.once('SIGINT',stopDeletionWorker);
}

const publicDirectory = fileURLToPath(new URL('./build/client/', import.meta.url));
const serverBundle = fileURLToPath(new URL('./build/server/index.js', import.meta.url));
if (!existsSync(publicDirectory) || !existsSync(serverBundle)) throw new Error('Production build missing. Run npm run build before starting.');
const renderApp=createRequestListener({build:()=>import('./build/server/index.js'),mode:process.env.NODE_ENV});
const port = Number(process.env.PORT || 3000);
const localTesting = localTestingEnabled(process.env,process.env.NODE_ENV==='development');
const adminOrigin = process.env.ADMIN_ORIGIN ? new URL(process.env.ADMIN_ORIGIN).host.toLowerCase() : '';
const r2ConnectOrigin = (()=>{try{const endpoint=new URL(process.env.R2_ENDPOINT_URL||'');return endpoint.protocol==='https:'?endpoint.origin:'';}catch{return '';}})();
const securityHeaders = { 'x-content-type-options':'nosniff', 'referrer-policy':'strict-origin-when-cross-origin', 'x-frame-options':'DENY', 'permissions-policy':'camera=(), microphone=(), geolocation=()', 'content-security-policy':`default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self' https://challenges.cloudflare.com; worker-src 'self' blob:; frame-src https://challenges.cloudflare.com; connect-src 'self' ${r2ConnectOrigin} https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https:` };
const sendError = (response, error, request) => {
  const status = Number(error?.status) || 500;
  if (status >= 500&&error?.code!=='region_check_unavailable') {
    const code=error?.code||'internal_error';
    console.error('Request failed:', JSON.stringify({method:request?.method,path:request?.url?.split('?')[0],code,message:['42601','42P18'].includes(code)?error?.message:undefined,position:['42601','42P18'].includes(code)?error?.position:undefined}));
  }
  response.writeHead(status, { 'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff',...(status===429&&Number.isFinite(error.retryAfter)?{'retry-after':String(error.retryAfter)}:{}) });
  response.end(JSON.stringify({ error: status >= 500&&error?.code!=='region_check_unavailable' ? 'Service is temporarily unavailable' : error.message, code: error?.code || 'internal_error' }));
};
// Post JSON contains both the complete text and the ordered text and media blocks.
const maxPostRequestBytes=48*1024;
function requestBody(request,maxBytes=256_000){
  if(Number(request.headers['content-length']||0)>maxBytes)throw Object.assign(new Error('Request body too large'),{status:413,code:'payload_too_large'});
  let size=0;return Readable.toWeb(request).pipeThrough(new TransformStream({transform(chunk,controller){size+=chunk.byteLength;if(size>maxBytes)throw Object.assign(new Error('Request body too large'),{status:413,code:'payload_too_large'});controller.enqueue(chunk);}}));
}

const regionPolicy=configureRegionPolicy();
const server=createServer((request,response)=>regionPolicy.run(request,()=>handleRequest(request,response)));

async function handleRequest(request, response) {
  for (const [name,value] of Object.entries(securityHeaders)) response.setHeader(name,value);
  if(rejectLocalTesting(request,response,localTesting))return;
  const requestUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  const isAdmin = !!adminOrigin && String(request.headers.host || '').toLowerCase() === adminOrigin;
  const publicOrigin=process.env.PUBLIC_APP_ORIGIN?new URL(process.env.PUBLIC_APP_ORIGIN).host.toLowerCase():'';
  const isPublic=!!publicOrigin&&String(request.headers.host||'').toLowerCase()===publicOrigin;
  if (requestUrl.pathname.startsWith('/api/')) {
    // Upload jobs are only created by these writes, so this is when the worker needs to look.
    if(!['GET','HEAD'].includes(request.method)&&/^\/api\/(media|posts|profile|admin)\b/.test(requestUrl.pathname))response.once('close',wakeMediaWorker);
    try {
      let result;
      const pausedUpload=isPublic?publicUploadPause(requestUrl.pathname,request.method):null;
      if (pausedUpload) result=pausedUpload;
      else if ((isPublic||isAdmin)&&requestUrl.pathname==='/api/config'&&request.method==='GET') result=Response.json({turnstileSiteKey:process.env.TURNSTILE_SITE_KEY||'',turnstileRequired:process.env.NODE_ENV==='production'},{headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
      else if (requestUrl.pathname === '/api/health' && request.method === 'GET') result = Response.json({ ok:true });
      else if (isPublic&&requestUrl.pathname==='/api/email/inbound') result=await handleInboundEmail(new Request(requestUrl,{method:request.method,headers:request.headers,body:requestBody(request,1_000_000),duplex:'half'}));
      else if(isPublic&&requestUrl.pathname.startsWith('/api/beta/')) result=await handlePublicBeta(new Request(requestUrl,{method:request.method,headers:request.headers,body:['GET','HEAD'].includes(request.method)?undefined:requestBody(request,16_384),duplex:'half'}),requestUrl);
      else if (isPublic&&requestUrl.pathname.startsWith('/api/auth/')) result=await handlePublicAuth(new Request(requestUrl,{method:request.method,headers:request.headers,body:['GET','HEAD'].includes(request.method)?undefined:requestBody(request,16_384),duplex:'half'}),requestUrl);
      else if (isPublic&&requestUrl.pathname==='/api/account/state') result=await handlePublicState(new Request(requestUrl,{method:request.method,headers:request.headers,body:['GET','HEAD'].includes(request.method)?undefined:requestBody(request,1_000_000),duplex:'half'}));
      else if (isPublic&&requestUrl.pathname.startsWith('/api/account/')) result=await handlePublicAccount(new Request(requestUrl,{method:request.method,headers:request.headers,body:['GET','HEAD'].includes(request.method)?undefined:requestBody(request,16_384),duplex:'half'}),requestUrl);
      else if (isPublic&&['/api/notifications','/api/notifications/read'].includes(requestUrl.pathname)) result=await handlePublicNotifications(new Request(requestUrl,{method:request.method,headers:request.headers,body:['GET','HEAD'].includes(request.method)?undefined:requestBody(request,16_384),duplex:'half'}),requestUrl);
      else if (isPublic&&requestUrl.pathname==='/api/reports'&&request.method==='POST') result=await submitReport(new Request(requestUrl,{method:request.method,headers:request.headers,body:requestBody(request,16_384),duplex:'half'}));
      else if (isPublic&&(requestUrl.pathname==='/api/support'||requestUrl.pathname.startsWith('/api/support/'))) result=await handlePublicSupport(new Request(requestUrl,{method:request.method,headers:request.headers,body:['GET','HEAD'].includes(request.method)?undefined:requestBody(request,16_384),duplex:'half'}),requestUrl);
      else if (isPublic&&(requestUrl.pathname==='/api/replies'||requestUrl.pathname==='/api/link-previews'||/^\/api\/(?:posts\/[0-9a-f-]+\/(?:likes|history)|replies\/[0-9a-f-]+(?:\/(?:likes|history))?)$/i.test(requestUrl.pathname))) result=await handlePublicContent(new Request(requestUrl,{method:request.method,headers:request.headers,body:['GET','HEAD'].includes(request.method)?undefined:requestBody(request,16_384),duplex:'half'}),requestUrl);
      else if (isPublic&&['/api/profiles','/api/profile','/api/social'].includes(requestUrl.pathname)||isPublic&&/^\/api\/(profiles|follows|follow-requests|blocks)\//.test(requestUrl.pathname)) result=await handlePublicSocial(new Request(requestUrl,{method:request.method,headers:request.headers,body:['GET','HEAD'].includes(request.method)?undefined:requestBody(request,16_384),duplex:'half'}),requestUrl);
      else if (isPublic&&requestUrl.pathname==='/api/posts'&&request.method==='GET') result=await listPublicPosts(new Request(requestUrl,{headers:request.headers}));
      else if (isPublic&&(requestUrl.pathname.match(/^\/api\/posts\/([0-9a-f-]+)\/retry-media$/i))&&request.method==='POST') result=await retryPublicPostMedia(new Request(requestUrl,{method:request.method,headers:request.headers}),requestUrl.pathname.match(/^\/api\/posts\/([0-9a-f-]+)\/retry-media$/i)[1]);
      else if (isPublic&&requestUrl.pathname.match(/^\/api\/posts\/[0-9a-f-]+\/analytics$/i)&&request.method==='GET') result=await getPublicPostAnalytics(new Request(requestUrl,{headers:request.headers}),requestUrl.pathname.split('/')[3]);
      else if (isPublic&&requestUrl.pathname==='/api/posts'&&request.method==='POST') result=await createPublicPost(new Request(requestUrl,{method:request.method,headers:request.headers,body:requestBody(request,maxPostRequestBytes),duplex:'half'}));
      else if (isPublic&&(requestUrl.pathname.match(/^\/api\/posts\/([0-9a-f-]+)$/i))&&['PATCH','DELETE'].includes(request.method)) { const id=requestUrl.pathname.match(/^\/api\/posts\/([0-9a-f-]+)$/i)[1]; result=request.method==='PATCH'?await updatePublicPost(new Request(requestUrl,{method:request.method,headers:request.headers,body:requestBody(request,maxPostRequestBytes),duplex:'half'}),id):await deletePublicPost(new Request(requestUrl,{method:request.method,headers:request.headers}),id); }
      else if (isPublic&&requestUrl.pathname==='/api/media/uploads'&&request.method==='POST') result=await startPublicUpload(new Request(requestUrl,{method:request.method,headers:request.headers,body:requestBody(request,8192),duplex:'half'}));
      else if (isPublic&&/^\/api\/profile-photos\/[0-9a-f-]+$/i.test(requestUrl.pathname)&&request.method==='GET') result=await readProfilePhoto(new Request(requestUrl,{headers:request.headers}),requestUrl.pathname.split('/')[3]);
      else if (isPublic&&(requestUrl.pathname.match(/^\/api\/media\/uploads\/([0-9a-f-]+)\/resume$/i))&&request.method==='POST') result=await resumePublicUpload(new Request(requestUrl,{method:request.method,headers:request.headers}),requestUrl.pathname.split('/')[4]);
      else if (isPublic&&requestUrl.pathname==='/api/media/uploads/complete'&&request.method==='POST') result=await completePublicUpload(new Request(requestUrl,{method:request.method,headers:request.headers,body:requestBody(request,8192),duplex:'half'}));
      else if (isPublic&&(requestUrl.pathname.match(/^\/api\/media\/uploads\/([0-9a-f-]+)$/i))&&request.method==='GET') result=await publicUploadStatus(new Request(requestUrl,{headers:request.headers}),requestUrl.pathname.split('/')[4]);
      else if (isPublic&&(requestUrl.pathname.match(/^\/api\/media\/([0-9a-f-]+)\/thumbnail$/i))&&request.method==='GET') result=await readPublicMediaThumbnail(new Request(requestUrl,{headers:request.headers}),requestUrl.pathname.split('/')[3]);
      else if ((isPublic||isAdmin)&&(requestUrl.pathname.match(/^\/api\/media\/([0-9a-f-]+)\/hls\/(.+)$/i))&&request.method==='GET') { const match=requestUrl.pathname.match(/^\/api\/media\/([0-9a-f-]+)\/hls\/(.+)$/i); result=await readPublicMediaHls(new Request(requestUrl,{headers:request.headers}),match[1],match[2]); }
      else if (isPublic&&(requestUrl.pathname.match(/^\/api\/media\/([0-9a-f-]+)$/i))&&request.method==='GET') result=await readPublicMedia(new Request(requestUrl,{headers:request.headers}),requestUrl.pathname.split('/')[3]);
      else if (!isAdmin) result = Response.json({ error:'Not found' }, { status:404, headers:{'cache-control':'no-store'} });
      else if (requestUrl.pathname === '/api/admin/auth/login' && request.method === 'POST') result = await beginLogin(new Request(requestUrl, { method:request.method, headers:request.headers, body:requestBody(request,16_384), duplex:'half' }));
      else if (requestUrl.pathname === '/api/admin/auth/login/verify-code' && request.method === 'POST') result = await verifyAdminLoginCode(new Request(requestUrl, { method:request.method, headers:request.headers, body:requestBody(request,16_384), duplex:'half' }));
      else if (requestUrl.pathname === '/api/admin/auth/login/resend' && request.method === 'POST') result = await resendAdminLoginCode(new Request(requestUrl, { method:request.method, headers:request.headers, body:requestBody(request,16_384), duplex:'half' }));
      else if (requestUrl.pathname === '/api/admin/auth/logout' && request.method === 'POST') result = await endSession(new Request(requestUrl, { headers:request.headers }));
      else result = await handleAdminApi(new Request(requestUrl, { method:request.method, headers:request.headers, body:['GET','HEAD'].includes(request.method) ? undefined : requestBody(request,32_768), duplex:'half' }), requestUrl);
      response.statusCode = result.status;
      for (const [name,value] of result.headers) if(name.toLowerCase()!=='set-cookie')response.setHeader(name,value);
      if(typeof result.headers.getSetCookie==='function'&&result.headers.getSetCookie().length)response.setHeader('set-cookie',result.headers.getSetCookie());
      if(result.body&&request.method==='GET'&&(result.headers.get('content-type')==='application/zip'||/^\/api\/media\/[0-9a-f-]+(?:\/thumbnail|\/hls\/.+)?$/i.test(requestUrl.pathname))&&(result.status===200||result.status===206)){
        await pipeline(Readable.fromWeb(result.body),response);
      }else response.end(Buffer.from(await result.arrayBuffer()));
    } catch (error) { if(!response.destroyed){if(response.headersSent)response.destroy(error);else sendError(response,error,request);} }
    return;
  }
  if(isPublic){const directive=await postIndexingDirective(requestUrl.pathname)||await profileIndexingDirective(requestUrl.pathname);response.setHeader('x-robots-tag',directive||crawlerDirective(requestUrl.pathname));}
  if(isPublic&&(requestUrl.pathname==='/sitemaps.xml'||requestUrl.pathname.startsWith('/sitemaps/'))){
    try{
      const result=await handlePublicSitemap(new Request(requestUrl,{method:request.method}));
      response.statusCode=result.status;
      for(const [name,value] of result.headers)response.setHeader(name,value);
      response.end(Buffer.from(await result.arrayBuffer()));
    }catch(error){sendError(response,error,request);}
    return;
  }
  if(/\.(?:html|css|js|mjs|json|svg|png|jpe?g|webp|ico|txt|woff2?|map)$/i.test(requestUrl.pathname)){
    handler(request,response,{ public:publicDirectory, cleanUrls:false, directoryListing:false }).catch(error=>{
      console.error('Static request failed:',error?.message || error);
      if(!response.headersSent)response.writeHead(500);
      response.end('Internal server error');
    });
    return;
  }
  const nonce=randomBytes(18).toString('base64url');
  response.setHeader('content-security-policy',`default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://challenges.cloudflare.com; worker-src 'self' blob:; frame-src https://challenges.cloudflare.com; connect-src 'self' ${r2ConnectOrigin} https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https:`);
  request.headers['x-rebur-csp-nonce']=nonce;
  renderApp(request,response);
}
server.listen(port,'0.0.0.0',()=>console.log(`Rebur services listening on port ${port}`));
