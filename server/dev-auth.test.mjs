import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createDevelopmentAuthMiddleware} from './dev-auth.mjs';

test('development birthday endpoint returns JSON, enforces eligibility and retains age blocks',async t=>{
  const middleware=createDevelopmentAuthMiddleware({});
  const server=createServer((request,response)=>middleware(request,response,()=>{response.writeHead(404);response.end('Not found');}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin=`http://127.0.0.1:${server.address().port}`;
  const post=(body,headers={})=>fetch(origin+'/api/auth/signup/eligibility',{method:'POST',headers:{'content-type':'application/json',origin,...headers},body:JSON.stringify(body)});
  const eligible=await post({birthday:'2000-01-01'});
  assert.equal(eligible.status,200);
  assert.deepEqual(await eligible.json(),{eligible:true});
  assert.equal(eligible.headers.get('cache-control'),'no-store');
  const invalid=await post({birthday:'2000-02-30'});
  assert.equal(invalid.status,400);
  assert.equal((await invalid.json()).code,'invalid_birthday');
  const underage=await post({birthday:new Date().toISOString().slice(0,10)});
  assert.equal(underage.status,403);
  assert.equal((await underage.json()).code,'signup_age_ineligible');
  const cookie=underage.headers.get('set-cookie');
  assert.match(cookie,/HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(cookie,/Secure/);
  const blocked=await post({birthday:'2000-01-01'},{cookie:cookie.split(';')[0]});
  assert.equal(blocked.status,403);
  assert.equal((await blocked.json()).code,'signup_age_ineligible');
  assert.equal((await post({birthday:'2000-01-01'},{origin:'https://untrusted.test'})).status,403);
  assert.equal((await post({birthday:'2000-01-01',extra:'x'.repeat(17_000)})).status,413);
  assert.equal((await fetch(origin+'/api/auth/signup/eligibility')).status,405);
  assert.equal((await fetch(origin+'/api/auth/signup',{method:'POST'})).status,404,'Middleware must not simulate account creation');
});

test('development birthday checks preserve configured regional restrictions',async t=>{
  const middleware=createDevelopmentAuthMiddleware({REBUR_ACCOUNT_REGIONS:'US-TN'});
  const server=createServer((request,response)=>middleware(request,response,()=>response.end()));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const response=await fetch(`http://127.0.0.1:${server.address().port}/api/auth/signup/eligibility`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({birthday:'2000-01-01'})});
  assert.equal(response.status,503);
  assert.equal((await response.json()).code,'region_check_unavailable');
});
