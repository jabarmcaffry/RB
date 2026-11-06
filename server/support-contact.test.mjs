import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {neonConfig} from '@neondatabase/serverless';
import {sendMail} from './public-auth.mjs';
import {automatedEmailNotice} from './support-contact.mjs';
import {handleInboundEmail} from './inbound-email.mjs';

test('Resend notices and no-reply auto-responses route people into the app without advertising nonexistent inboxes',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  await db.exec('create table inbound_email_auto_replies(email_id text primary key,replied_at timestamptz)');
  const secret=Buffer.from('fake webhook signing key for this test only'),variables={PUBLIC_APP_ORIGIN:'https://rebur.test',EMAIL_FROM:'Rebur <no-reply@rebur.test>',RESEND_API_KEY:'test-only',SUPPORT_EMAIL:'unused-support@rebur.test',DATABASE_URL:'postgres://test:test@contact.test/rebur',RESEND_INBOUND_WEBHOOK_SECRET:'whsec_'+secret.toString('base64')};
  const before=Object.fromEntries(Object.keys(variables).map(key=>[key,process.env[key]])),priorFetch=globalThis.fetch,priorNeon=neonConfig.fetchFunction;
  Object.assign(process.env,variables);
  t.after(()=>{globalThis.fetch=priorFetch;neonConfig.fetchFunction=priorNeon;for(const [key,value] of Object.entries(before)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  const sent=[];globalThis.fetch=async(url,init)=>{assert.equal(url,'https://api.resend.com/emails');sent.push(JSON.parse(init.body));return Response.json({id:'test-message'});};
  neonConfig.fetchFunction=async(_url,{body})=>{const {query,params}=JSON.parse(body),{rows,fields}=await db.query(query,params,{rowMode:'array',parsers:{1184:String}});return Response.json({fields,rows:rows.map(row=>row.map(value=>value===null?null:String(value)))});};
  const notice=automatedEmailNotice();assert.match(notice.text,/Settings → Contact support/);assert.match(notice.html,/https:\/\/rebur.test\/settings\/support/);
  await sendMail('recipient@example.test','Your sign-in code','Your code is 123456.','<p>Your code is 123456.</p>');
  const payload=JSON.stringify({type:'email.received',data:{email_id:'test-inbound',from:'Sender <sender@example.test>',to:['no-reply@rebur.test']}}),timestamp=String(Math.floor(Date.now()/1000)),id='test-svix-id';
  const signature=createHmac('sha256',secret).update(`${id}.${timestamp}.${payload}`).digest('base64');
  const received=()=>handleInboundEmail(new Request('https://rebur.test/api/email/inbound',{method:'POST',headers:{'svix-id':id,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature},body:payload}));
  assert.equal((await received()).status,200);assert.equal((await (await received()).json()).duplicate,true);
  assert.equal(sent.length,2);
  for(const mail of sent){assert.equal(mail.from,variables.EMAIL_FROM);assert.match(mail.text,/no-reply/);assert.match(mail.text,/https:\/\/rebur.test\/settings\/support/);assert.match(mail.html,/Settings → Contact support/);assert.doesNotMatch(JSON.stringify(mail),/support@|legal@|mailto:/);}
});
