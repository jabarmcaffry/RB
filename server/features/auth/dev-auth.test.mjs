import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createDevelopmentAuthMiddleware} from './dev-auth.mjs';

async function invoke(middleware,{path='/api/auth/signup/eligibility',method='POST',headers={},body}={}){
  let status=0,responseHeaders={},responseBody='';
  const incoming=Readable.from(body===undefined?[]:[Buffer.from(body)]);
  Object.assign(incoming,{url:path,method,headers:{host:'rebur.test',...(body===undefined?{}:{'content-type':'application/json'}),...headers},socket:{remoteAddress:'127.0.0.1'}});
  const outgoing={
    writeHead(code,headers={}){status=code;responseHeaders={...headers};},
    end(value){if(value!==undefined)responseBody+=Buffer.isBuffer(value)?value.toString():String(value);},
  };
  await middleware(incoming,outgoing,()=>{outgoing.writeHead(404);outgoing.end('Not found');});
  return {
    status,
    headers:{get(name){return responseHeaders[name.toLowerCase()]??null;}},
    text(){return responseBody;},
    async json(){return JSON.parse(responseBody);},
  };
}

test('development birthday endpoint returns JSON, enforces eligibility and retains age blocks',async()=>{
  const middleware=createDevelopmentAuthMiddleware({});
  const post=(body,headers={})=>invoke(middleware,{headers:{origin:'http://rebur.test',...headers},body:JSON.stringify(body)});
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
  assert.equal((await invoke(middleware,{method:'GET'})).status,405);
  const signup=await invoke(middleware,{path:'/api/auth/signup',method:'POST'});
  assert.equal(signup.status,404,'Middleware must not simulate account creation');
  assert.equal(signup.text(),'Not found');
});

test('development birthday checks preserve configured regional restrictions',async()=>{
  const middleware=createDevelopmentAuthMiddleware({REBUR_ACCOUNT_REGIONS:'US-TN'});
  const response=await invoke(middleware,{headers:{origin:'http://rebur.test'},body:JSON.stringify({birthday:'2000-01-01'})});
  assert.equal(response.status,503);
  assert.equal((await response.json()).code,'region_check_unavailable');
});
