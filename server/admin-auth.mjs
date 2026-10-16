import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { database } from './db.mjs';

const cookieName = 'rebur_admin_session';
const stateCookie = 'rebur_admin_oidc';
const hash = value => createHash('sha256').update(value).digest();
async function denied(request, subject, action, reason) {
  try {
    await database()`insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) values (${subject},'access_denied','admin_api',${new URL(request.url).pathname},${randomBytes(16).toString('hex')},${reason},jsonb_build_object('method',${request.method}))`;
  } catch { /* Access stays denied if the audit store is unavailable. */ }
}
const b64 = value => Buffer.from(value).toString('base64url');
const signingKey = () => {
  const value = process.env.ADMIN_SESSION_SIGNING_KEY || '';
  if (Buffer.byteLength(value) < 32) throw Object.assign(new Error('Admin session signing key must contain at least 32 bytes'), { status: 503, code: 'auth_unavailable' });
  return value;
};
const signed = payload => {
  const body = b64(JSON.stringify(payload));
  return `${body}.${createHmac('sha256', signingKey()).update(body).digest('base64url')}`;
};
function verifySigned(value) {
  const [body, signature, extra] = String(value || '').split('.');
  if (!body || !signature || extra) return null;
  const expected = createHmac('sha256', signingKey()).update(body).digest();
  let received;
  try { received = Buffer.from(signature, 'base64url'); } catch { return null; }
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  try { const data = JSON.parse(Buffer.from(body, 'base64url').toString()); return data.exp > Date.now() ? data : null; } catch { return null; }
}
function cookies(request) {
  return Object.fromEntries((request.headers.get('cookie') || '').split(';').map(part => part.trim().split(/=(.*)/s, 2)).filter(([key, value]) => key && value !== undefined).map(([key, value]) => [key, decodeURIComponent(value)]));
}
function cookie(name, value, request, maxAge) {
  const secure = new URL(origin()).protocol === 'https:' ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}
function origin() {
  const value = process.env.ADMIN_ORIGIN;
  if (!value) throw Object.assign(new Error('ADMIN_ORIGIN is required'), { status: 503, code: 'auth_unavailable' });
  return new URL(value).origin;
}
function requireAdminHost(request) {
  if (new URL(request.url).host.toLowerCase() !== new URL(origin()).host.toLowerCase()) throw Object.assign(new Error('Admin API is only available on the configured admin host'), { status: 404, code: 'not_found' });
}
let discoveryCache;
async function discovery() {
  const issuer = process.env.ADMIN_OIDC_ISSUER;
  const clientId = process.env.ADMIN_OIDC_CLIENT_ID;
  const clientSecret = process.env.ADMIN_OIDC_CLIENT_SECRET;
  if (!issuer || !clientId || !clientSecret) throw Object.assign(new Error('OIDC sign-in is not configured'), { status: 503, code: 'auth_unavailable' });
  const key = `${issuer}|${clientId}`;
  if (discoveryCache?.key === key && discoveryCache.exp > Date.now()) return discoveryCache.value;
  const response = await fetch(`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw Object.assign(new Error('Identity provider discovery failed'), { status: 503, code: 'oidc_unavailable' });
  const value = await response.json();
  if (value.issuer !== issuer || !value.authorization_endpoint || !value.token_endpoint || !value.jwks_uri) throw Object.assign(new Error('Identity provider metadata is invalid'), { status: 503, code: 'oidc_unavailable' });
  discoveryCache = { key, value, exp: Date.now() + 30 * 60_000 };
  return value;
}

export async function beginLogin(request) {
  requireAdminHost(request);
  const metadata = await discovery();
  const state = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const redirectUri = `${origin()}/api/admin/auth/callback`;
  const data = new URL(metadata.authorization_endpoint);
  data.searchParams.set('client_id', process.env.ADMIN_OIDC_CLIENT_ID);
  data.searchParams.set('response_type', 'code');
  data.searchParams.set('scope', 'openid email profile');
  data.searchParams.set('redirect_uri', redirectUri);
  data.searchParams.set('state', state);
  data.searchParams.set('nonce', nonce);
  data.searchParams.set('code_challenge', challenge);
  data.searchParams.set('code_challenge_method', 'S256');
  if (process.env.ADMIN_OIDC_MFA_ACR) data.searchParams.set('acr_values', process.env.ADMIN_OIDC_MFA_ACR);
  return new Response(null, { status: 302, headers: { location: data.href, 'set-cookie': cookie(stateCookie, signed({ state, nonce, verifier, exp: Date.now() + 10 * 60_000 }), request, 600), 'cache-control': 'no-store' } });
}

export async function finishLogin(request) {
  requireAdminHost(request);
  const url = new URL(request.url);
  const state = verifySigned(cookies(request)[stateCookie]);
  if (!state || !url.searchParams.get('state') || state.state !== url.searchParams.get('state') || !url.searchParams.get('code')) throw Object.assign(new Error('Sign-in state is invalid or expired'), { status: 400, code: 'invalid_login_state' });
  const metadata = await discovery();
  const body = new URLSearchParams({ grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: `${origin()}/api/admin/auth/callback`, client_id: process.env.ADMIN_OIDC_CLIENT_ID, code_verifier: state.verifier });
  const authHeaders = process.env.ADMIN_OIDC_CLIENT_AUTH_METHOD === 'post'
    ? { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }
    : { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', authorization: `Basic ${Buffer.from(`${process.env.ADMIN_OIDC_CLIENT_ID}:${process.env.ADMIN_OIDC_CLIENT_SECRET}`).toString('base64')}` };
  if (process.env.ADMIN_OIDC_CLIENT_AUTH_METHOD === 'post') body.set('client_secret', process.env.ADMIN_OIDC_CLIENT_SECRET);
  const tokenResponse = await fetch(metadata.token_endpoint, { method: 'POST', headers: authHeaders, body, signal: AbortSignal.timeout(10_000) });
  if (!tokenResponse.ok) throw Object.assign(new Error('Identity provider rejected the sign-in exchange'), { status: 401, code: 'oidc_exchange_failed' });
  const token = await tokenResponse.json();
  const jwks = createRemoteJWKSet(new URL(metadata.jwks_uri));
  const { payload } = await jwtVerify(token.id_token, jwks, { issuer: metadata.issuer, audience: process.env.ADMIN_OIDC_CLIENT_ID, algorithms: ['RS256', 'ES256', 'PS256'] });
  const mfaAcr = process.env.ADMIN_OIDC_MFA_ACR;
  const mfaMethods = Array.isArray(payload.amr) && payload.amr.some(method => ['mfa','otp','hwk','fido','webauthn'].includes(String(method).toLowerCase()));
  if (payload.nonce !== state.nonce || !payload.sub || !payload.email || payload.email_verified !== true || !(mfaMethods || (mfaAcr && payload.acr === mfaAcr))) throw Object.assign(new Error('Identity token must include a verified email and the configured strong-authentication claim'), { status: 401, code: 'invalid_identity' });
  const subject = `${metadata.issuer}|${payload.sub}`;
  const email = String(payload.email).trim().toLowerCase();
  const domain = String(process.env.ADMIN_EMAIL_DOMAIN || 'rebur.co').trim().replace(/^@/, '').toLowerCase();
  if (!domain || !email.endsWith(`@${domain}`)) throw Object.assign(new Error(`Rebur Admin requires a verified @${domain} company email`), { status: 403, code: 'company_email_required' });
  const sql = database();
  let provisioned;
  try {
    provisioned = await sql`with principal as (insert into admin_principals(subject,email,active) values (${subject},${email},true) on conflict (subject) do update set email=excluded.email,updated_at=now() where admin_principals.active=true and lower(admin_principals.email)=lower(excluded.email) returning subject), granted as (insert into admin_role_grants(subject,role,granted_by) select subject,'admin',${`company_email:${domain}`} from principal on conflict (subject,role) where revoked_at is null do nothing returning subject), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select subject,'admin_domain_provision','admin_principal',subject,${randomBytes(16).toString('hex')},'Verified company email domain access',jsonb_build_object('email',${email},'domain',${domain}) from principal returning id) select subject from principal`;
  } catch (error) {
    if (error?.code === '23505') throw Object.assign(new Error('This company email is already linked to another Rebur Admin identity'), { status: 403, code: 'admin_identity_conflict' });
    throw error;
  }
  if (!provisioned.length) throw Object.assign(new Error('This verified company account is inactive or does not match its existing administrator record'), { status: 403, code: 'admin_not_active' });
  const sessionToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 8 * 60 * 60_000);
  await sql.transaction([
    sql`insert into admin_sessions (token_hash, subject, expires_at) values (${hash(sessionToken)}, ${subject}, ${expiresAt.toISOString()})`,
    sql`insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) values (${subject},'admin_login','admin_session',${hash(sessionToken).toString('hex')},${randomBytes(16).toString('hex')},'OIDC authentication',jsonb_build_object('email',${String(payload.email)}))`
  ]);
  const headers = new Headers({ location: '/', 'cache-control': 'no-store' });
  headers.append('set-cookie', cookie(cookieName, sessionToken, request, 8 * 60 * 60));
  headers.append('set-cookie', cookie(stateCookie, '', request, 0));
  return new Response(null, { status: 302, headers });
}

export async function adminSession(request, roles = []) {
  requireAdminHost(request);
  const token = cookies(request)[cookieName];
  if (!token || token.length > 128) { await denied(request,null,'session','No valid admin session cookie'); throw Object.assign(new Error('Admin sign-in required'), { status: 401, code: 'unauthorized' }); }
  const sql = database();
  const rows = await sql`select p.subject, p.email, coalesce(array_agg(g.role) filter (where g.role is not null), array[]::text[]) as roles from admin_sessions s join admin_principals p on p.subject = s.subject left join admin_role_grants g on g.subject = p.subject and g.revoked_at is null where s.token_hash = ${hash(token)} and s.revoked_at is null and s.expires_at > now() and p.active = true group by p.subject, p.email limit 1`;
  if (!rows.length) { await denied(request,null,'session','Expired, revoked, or unknown admin session'); throw Object.assign(new Error('Admin session expired'), { status: 401, code: 'unauthorized' }); }
  const user = { subject: rows[0].subject, email: rows[0].email, roles: rows[0].roles };
  if (!user.roles.length) { await denied(request,user.subject,'role','No active role grant'); throw Object.assign(new Error('This account has no active Rebur Admin role'), { status: 403, code: 'forbidden' }); }
  if (roles.length && !roles.some(role => user.roles.includes(role))) { await denied(request,user.subject,'role','Insufficient role for requested action'); throw Object.assign(new Error('This action is not allowed for your admin role'), { status: 403, code: 'forbidden' }); }
  await sql`update admin_sessions set last_seen_at = now() where token_hash = ${hash(token)}`;
  return user;
}

export async function endSession(request) {
  requireAdminHost(request);
  const token = cookies(request)[cookieName];
  if (token && token.length <= 128) await database()`with revoked as (update admin_sessions set revoked_at=now() where token_hash=${hash(token)} and revoked_at is null returning subject), logged as (insert into audit_events(actor_subject,event_type,entity_type,entity_id,request_id,reason,new_value) select subject,'admin_logout','admin_session',${hash(token).toString('hex')},${randomBytes(16).toString('hex')},'Admin signed out','{"revoked":true}'::jsonb from revoked returning id) select id from logged`;
  const headers = new Headers({ 'cache-control': 'no-store' });
  headers.append('set-cookie', cookie(cookieName, '', request, 0));
  headers.append('set-cookie', cookie(stateCookie, '', request, 0));
  return new Response(null, { status: 204, headers });
}
