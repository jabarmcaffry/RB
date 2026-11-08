import webpush from 'web-push';
import { database } from './db.mjs';
import {sendMail} from './public-auth.mjs';
import {supportUrl} from './support-contact.mjs';

let vapidPromise;
async function vapidConfig(){
  if(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY){return {publicKey:process.env.VAPID_PUBLIC_KEY,privateKey:process.env.VAPID_PRIVATE_KEY,subject:process.env.VAPID_SUBJECT||supportUrl()};}
  if(!vapidPromise){vapidPromise=(async()=>{const sql=database();let rows=await sql`select public_key,private_key,subject from public_push_vapid_keys where singleton=true`;if(!rows.length){const keys=webpush.generateVAPIDKeys();await sql`insert into public_push_vapid_keys(singleton,public_key,private_key) values (true,${keys.publicKey},${keys.privateKey}) on conflict(singleton) do nothing`;rows=await sql`select public_key,private_key,subject from public_push_vapid_keys where singleton=true`;}if(!rows.length)throw new Error('Push keys are unavailable.');return {publicKey:rows[0].public_key,privateKey:rows[0].private_key,subject:rows[0].subject};})();vapidPromise.catch(()=>{vapidPromise=undefined;});}
  return vapidPromise;
}
async function webPush(){const config=await vapidConfig();webpush.setVapidDetails(config.subject,config.publicKey,config.privateKey);return webpush;}
export async function publicVapidKey(){return (await vapidConfig()).publicKey;}
export async function deliverActivityNotification(...args){
  try{await deliverNotification(...args);}catch{console.error('Activity notification delivery failed.');}
}
export async function deliverNotification(recipient,actor,targetKind,targetId,kind,text,setting,dependencies={}){
  if(recipient===actor)return;
  const sql=dependencies.sql||database();
  const [allowed]=await sql`
    select (select state->'settings' from public_account_state where account_id=${recipient}) settings
    where not exists(
      select 1 from public_posts p
      where p.id=case
        when ${targetKind}='post' then ${targetId}::uuid
        when ${targetKind}='reply' then (select post_id from public_replies where id=${targetId}::uuid)
      end
      and p.account_id<>${recipient}
      and (p.audience='private' or (p.audience='followers' and not exists(
        select 1 from public_follows f
        join public_follows mutual on mutual.requester_id=f.recipient_id and mutual.recipient_id=f.requester_id
        where f.requester_id=${recipient} and f.recipient_id=p.account_id
      )))
    )`;
  if(!allowed)return;
  const preferences=allowed.settings||{};
  if(preferences[setting]!==false)await sql`insert into public_notifications(recipient_id,actor_id,target_kind,target_id,kind,body) values (${recipient},${actor},${targetKind},${targetId},${kind},${text})`;
  if(preferences.notifyEmail!==true&&preferences.notifyPush!==true)return;
  const [account,subscriptions]=await Promise.all([
    preferences.notifyEmail===true?sql`select email from user_accounts where id=${recipient} and email_verified_at is not null`:Promise.resolve([]),
    preferences.notifyPush===true?sql`select id,endpoint,p256dh,auth_secret from public_push_subscriptions where account_id=${recipient}`:Promise.resolve([])
  ]);
  if(preferences.notifyEmail===true&&account[0]&&process.env.RESEND_API_KEY&&process.env.EMAIL_FROM){
    try{const origin=process.env.PUBLIC_APP_ORIGIN||'https://www.rebur.co';await sendMail(account[0].email,'New activity on Rebur',`${text}\n\nOpen Rebur to view this update.`,`<p>${escapeHtml(text)}</p><p><a href="${escapeHtml(origin)}">Open Rebur</a></p>`);}catch{console.error('Notification email delivery failed.');}
  }
  const sender=preferences.notifyPush===true?await webPush():null;
  if(sender&&subscriptions.length){
    const payload=JSON.stringify({title:'Rebur',body:text,url:targetKind==='profile'?'/':`/p/${targetId}`});
    await Promise.all(subscriptions.map(async subscription=>{try{await sender.sendNotification({endpoint:subscription.endpoint,keys:{p256dh:subscription.p256dh,auth:subscription.auth_secret}},payload);}catch(error){if(error.statusCode===404||error.statusCode===410){await sql`delete from public_push_subscriptions where id=${subscription.id}`;}else console.error('Push notification delivery failed.');}}));
  }
}
function escapeHtml(value){return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');}
