import {database} from '../../infrastructure/database.mjs';
import {configureWebPush,generateVapidKeys} from '../../infrastructure/push.mjs';
import {supportUrl} from '../support/contact.mjs';
let vapidPromise;
async function vapidConfig(){
  if(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY)return {publicKey:process.env.VAPID_PUBLIC_KEY,privateKey:process.env.VAPID_PRIVATE_KEY,subject:process.env.VAPID_SUBJECT||supportUrl()};
  if(!vapidPromise){vapidPromise=(async()=>{const sql=database();let rows=await sql`select public_key,private_key,subject from public_push_vapid_keys where singleton=true`;if(!rows.length){const keys=generateVapidKeys();await sql`insert into public_push_vapid_keys(singleton,public_key,private_key) values (true,${keys.publicKey},${keys.privateKey}) on conflict(singleton) do nothing`;rows=await sql`select public_key,private_key,subject from public_push_vapid_keys where singleton=true`;}if(!rows.length)throw new Error('Push keys are unavailable.');return {publicKey:rows[0].public_key,privateKey:rows[0].private_key,subject:rows[0].subject};})();vapidPromise.catch(()=>{vapidPromise=undefined;});}
  return vapidPromise;
}
export async function publicVapidKey(){return (await vapidConfig()).publicKey;}
export async function pushTransport(){return configureWebPush(await vapidConfig());}
