export function supportUrl(){return new URL('/settings/support',process.env.PUBLIC_APP_ORIGIN||'https://www.rebur.co').href;}
const escapeHtml=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
export function automatedEmailNotice(){
  const url=supportUrl();
  return {
    text:`\n\nThis is an automated email from a no-reply address. Replies to this email are not monitored. For help, open Rebur and go to Settings → Contact support: ${url}. Send your request and read replies in the app.`,
    html:`<hr><p style="font-size:13px;color:#777">This is an automated email from a no-reply address. Replies to this email are not monitored. For help, open Rebur and go to <a href="${escapeHtml(url)}">Settings → Contact support</a>. Send your request and read replies in the app.</p>`,
  };
}
