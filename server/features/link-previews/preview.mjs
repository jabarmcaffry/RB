import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 4000;
const POSITIVE_TTL = 6 * 60 * 60 * 1000;
const NEGATIVE_TTL = 10 * 60 * 1000;
const CACHE_LIMIT = 500;
const cache = new Map();

/** The first web link in a block of text, without trailing punctuation. */
export function firstLinkIn(text) {
  const match = /https?:\/\/[^\s<>"']+/i.exec(String(text || ''));
  if (!match) return null;
  const link = match[0].replace(/[.,;:!?)\]}'"]+$/u, '');
  try {
    const url = new URL(link);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch { return null; }
}

/** True only for addresses on the public internet. */
export function isPublicAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || b === 0)) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (net.isIPv6(address)) {
    const lower = address.toLowerCase();
    if (lower === '::' || lower === '::1') return false;
    if (/^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith('ff')) return false;
    if (lower.startsWith('2001:db8')) return false;
    if (lower.startsWith('::ffff:')) { const mapped = lower.slice(7); return net.isIPv4(mapped) ? isPublicAddress(mapped) : false; }
    return true;
  }
  return false;
}

// Checks every address at connection time, so a hostname cannot resolve to a private address after validation.
function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: options?.family || 4 }];
    if (!list.length || list.some(entry => !isPublicAddress(entry.address))) return callback(Object.assign(new Error('Address is not allowed.'), { code: 'EBLOCKED' }));
    if (options?.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, entity) => {
    const lower = entity.toLowerCase();
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    if (lower === 'nbsp') return ' ';
    const code = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
  });
}

const clean = (value, limit) => {
  const text = decodeEntities(String(value || '')).replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
};

/** Reads Open Graph / Twitter card metadata. Returns null when the page has nothing worth a card. */
export function parsePreview(html, pageUrl) {
  const head = String(html).split(/<\/head>/i)[0] || '';
  const meta = new Map();
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const attributes = {};
    for (const match of tag.matchAll(/([a-zA-Z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attributes[match[1].toLowerCase()] = match[2] ?? match[3] ?? '';
    const key = (attributes.property || attributes.name || '').toLowerCase();
    if (key && attributes.content !== undefined && !meta.has(key)) meta.set(key, attributes.content);
  }
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  const title = clean(meta.get('og:title') || meta.get('twitter:title') || titleTag, 140);
  const description = clean(meta.get('og:description') || meta.get('twitter:description') || meta.get('description'), 240);
  let image = null;
  const rawImage = meta.get('og:image') || meta.get('og:image:url') || meta.get('twitter:image');
  if (rawImage) {
    try { const resolved = new URL(decodeEntities(rawImage), pageUrl); if (resolved.protocol === 'https:') image = resolved.href; } catch { /* ignore bad image URLs */ }
  }
  const hasCard = meta.has('og:title') || meta.has('twitter:title') || image || description;
  if (!title || !hasCard) return null;
  const domain = new URL(pageUrl).hostname.replace(/^www\./, '');
  return { url: pageUrl, title, description, image, siteName: clean(meta.get('og:site_name'), 60) || domain, domain };
}

function requestOnce(url, { lookup, timeoutMs, maxBytes }) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(url, {
      method: 'GET', lookup, timeout: timeoutMs,
      headers: { 'user-agent': 'ReburLinkPreview/1.0', accept: 'text/html,application/xhtml+xml;q=0.9', 'accept-language': 'en', 'accept-encoding': 'identity' },
    }, response => {
      const status = response.statusCode || 0;
      if (status >= 300 && status < 400 && response.headers.location) { response.resume(); resolve({ redirect: String(response.headers.location) }); return; }
      const type = String(response.headers['content-type'] || '').toLowerCase();
      if (status !== 200 || !(type.includes('text/html') || type.includes('application/xhtml'))) { response.resume(); resolve(null); return; }
      const chunks = []; let size = 0;
      const finish = () => resolve({ html: Buffer.concat(chunks).toString('utf8') });
      response.on('data', chunk => {
        size += chunk.length; chunks.push(chunk);
        if (size >= maxBytes || /<\/head>/i.test(chunk.toString('latin1'))) { response.destroy(); finish(); }
      });
      response.on('end', finish);
      response.on('error', () => finish());
    });
    request.on('timeout', () => request.destroy(Object.assign(new Error('Timed out.'), { code: 'ETIMEDOUT' })));
    request.on('error', reject);
    request.end();
  });
}

/** Fetches a page and builds a preview. Never throws; returns null when there is nothing to show. */
export async function fetchPreview(rawUrl, { allowPrivateNetwork = false, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES } = {}) {
  try {
    let url = new URL(rawUrl);
    const lookup = allowPrivateNetwork ? undefined : safeLookup;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      if (url.username || url.password) return null;
      if (!allowPrivateNetwork) {
        if (url.port && url.port !== '80' && url.port !== '443') return null;
        const host = url.hostname.replace(/^\[|\]$/g, '');
        if (net.isIP(host) && !isPublicAddress(host)) return null;
        if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return null;
      }
      const result = await requestOnce(url, { lookup, timeoutMs, maxBytes });
      if (!result) return null;
      if (result.redirect) { url = new URL(result.redirect, url); continue; }
      return parsePreview(result.html, url.href);
    }
    return null;
  } catch { return null; }
}

/** Cached preview lookup used by the API. */
export async function previewForUrl(rawUrl, options = {}) {
  const key = String(rawUrl);
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.preview;
  const preview = await (options.fetcher || fetchPreview)(rawUrl, options);
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, { preview, expires: Date.now() + (preview ? POSITIVE_TTL : NEGATIVE_TTL) });
  return preview;
}

export function clearPreviewCache() { cache.clear(); }
