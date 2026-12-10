import {database} from '../../infrastructure/database.mjs';
import {sendTransactionalEmail} from './email-delivery.mjs';
import {pushTransport} from './push-delivery.mjs';
export {publicVapidKey} from './push-delivery.mjs';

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
    try{const origin=process.env.PUBLIC_APP_ORIGIN||'https://www.rebur.co';await sendTransactionalEmail(account[0].email,'New activity on Rebur',`${text}\n\nOpen Rebur to view this update.`,`<p>${escapeHtml(text)}</p><p><a href="${escapeHtml(origin)}">Open Rebur</a></p>`);}catch{console.error('Notification email delivery failed.');}
  }
  const sender=preferences.notifyPush===true?await pushTransport():null;
  if(sender&&subscriptions.length){
    const payload=JSON.stringify({title:'Rebur',body:text,url:targetKind==='profile'?'/':`/p/${targetId}`});
    await Promise.all(subscriptions.map(async subscription=>{try{await sender.sendNotification({endpoint:subscription.endpoint,keys:{p256dh:subscription.p256dh,auth:subscription.auth_secret}},payload);}catch(error){if(error.statusCode===404||error.statusCode===410){await sql`delete from public_push_subscriptions where id=${subscription.id}`;}else console.error('Push notification delivery failed.');}}));
  }
}
function escapeHtml(value){return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');}
