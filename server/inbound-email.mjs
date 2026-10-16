import { createHmac, timingSafeEqual } from 'node:crypto';
import { database } from './db.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const emailAddress=value=>{const text=String(value||'').trim();const match=text.match(/<([^<>]+)>/);return (match?.[1]||text).trim().toLowerCase();};

function validSignature(request,body){
  const secret=process.env.RESEND_INBOUND_WEBHOOK_SECRET||'';const id=request.headers.get('svix-id')||'';const timestamp=request.headers.get('svix-timestamp')||'';const signatures=request.headers.get('svix-signature')||'';
  if(!secret.startsWith('whsec_')||!id||!timestamp||!signatures)return false;
  const seconds=Number(timestamp);if(!Number.isFinite(seconds)||Math.abs(Date.now()/1000-seconds)>300)return false;
  let key;try{key=Buffer.from(secret.slice(6),'base64');}catch{return false;}if(!key.length)return false;
  const expected=createHmac('sha256',key).update(`${id}.${timestamp}.${body}`).digest();
  return signatures.split(' ').some(entry=>{const [version,value]=entry.split(',',2);if(version!=='v1'||!value)return false;try{const actual=Buffer.from(value,'base64');return actual.length===expected.length&&timingSafeEqual(actual,expected);}catch{return false;}});
}

export async function handleInboundEmail(request){
  if(request.method!=='POST')return json({error:'Method not allowed'},405);
  const raw=await request.text();if(raw.length>1_000_000)return json({error:'Webhook payload too large'},413);
  if(!validSignature(request,raw))return json({error:'Invalid webhook signature'},401);
  let event;try{event=JSON.parse(raw);}catch{return json({error:'Invalid webhook payload'},400);}
  if(event.type!=='email.received')return json({received:true});
  const data=event.data||{};const emailId=String(data.email_id||'');const sender=emailAddress(data.from);const from=String(process.env.EMAIL_FROM||'');const automatedAddress=emailAddress(process.env.EMAIL_AUTOREPLY_ADDRESS||from);const support=emailAddress(process.env.SUPPORT_EMAIL||'support@rebur.co');const senderLocal=sender.split('@')[0]||'';const headers=Object.fromEntries(Object.entries(data.headers||{}).map(([key,value])=>[key.toLowerCase(),String(value)]));
  const recipients=Array.isArray(data.to)?data.to.map(emailAddress):[];
  if(!emailId||!sender||!automatedAddress||!recipients.includes(automatedAddress)||sender===automatedAddress||sender===support||['no-reply','noreply','mailer-daemon','postmaster'].includes(senderLocal)||headers['auto-submitted'])return json({received:true});
  const sql=database();const claimed=await sql`insert into inbound_email_auto_replies(email_id) values (${emailId}) on conflict do nothing returning email_id`;if(!claimed.length)return json({received:true,duplicate:true});
  try{
    const text=`Thanks for reaching out. This inbox sends automated account messages and is not monitored by our support team. For help, please email ${support}. We appreciate your understanding.`;
    const html=`<p>Thanks for reaching out.</p><p>This inbox sends automated account messages and is not monitored by our support team. For help, please email <a href="mailto:${support}">${support}</a>.</p><p>We appreciate your understanding.</p>`;
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:`Bearer ${process.env.RESEND_API_KEY||''}`,'content-type':'application/json'},body:JSON.stringify({from:from||automatedAddress,to:[sender],subject:'Re: Your message to Rebur',text,html}),signal:AbortSignal.timeout(12_000)});
    if(!response.ok)throw new Error('Email auto-reply delivery failed');
    await sql`update inbound_email_auto_replies set replied_at=now() where email_id=${emailId}`;
    return json({received:true,replied:true});
  }catch(error){await sql`delete from inbound_email_auto_replies where email_id=${emailId} and replied_at is null`;throw error;}
}
