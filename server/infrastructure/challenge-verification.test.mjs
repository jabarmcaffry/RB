import assert from 'node:assert/strict';
import test from 'node:test';
import {verifyTurnstile} from './challenge-verification.mjs';

const request=new Request('https://www.rebur.test/api/auth/login',{method:'POST'});

test('Turnstile rejects absent tokens when configured',async()=>{
  await assert.rejects(verifyTurnstile(request,'','login',{
    secret:'test-secret',siteKey:'test-site-key',required:true,
  }),error=>error.status===403&&error.code==='turnstile_failed');
});

test('Turnstile requires matching action and trusted hostname',async()=>{
  const fetchImpl=async(_url,init)=>{
    assert.equal(init.headers['content-type'],'application/x-www-form-urlencoded');
    assert.equal(new URLSearchParams(init.body).get('response'),'valid-token');
    assert.equal(new URLSearchParams(init.body).get('secret'),'test-secret');
    return Response.json({success:true,action:'signup',hostname:'www.rebur.test'});
  };
  await assert.rejects(verifyTurnstile(request,'valid-token','login',{
    secret:'test-secret',siteKey:'test-site-key',required:true,fetchImpl,trustedHosts:['www.rebur.test'],
  }),error=>error.status===403&&error.code==='turnstile_failed');
});

test('Turnstile rejects malformed Siteverify results',async()=>{
  await assert.rejects(verifyTurnstile(request,'valid-token','login',{
    secret:'test-secret',siteKey:'test-site-key',required:true,trustedHosts:['www.rebur.test'],
    fetchImpl:async()=>Response.json({success:true,action:'login',hostname:7}),
  }),error=>error.status===403&&error.code==='turnstile_failed');
});

test('Turnstile accepts a valid one-time response for its action and host',async()=>{
  let called=false;
  await verifyTurnstile(request,'valid-token','login',{
    secret:'test-secret',siteKey:'test-site-key',required:true,
    trustedHosts:['www.rebur.test'],
    fetchImpl:async(url,init)=>{
      called=true;
      assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
      assert.equal(init.method,'POST');
      assert.equal(init.headers['content-type'],'application/x-www-form-urlencoded');
      assert.equal(new URLSearchParams(init.body).get('secret'),'test-secret');
      assert.equal(new URLSearchParams(init.body).get('response'),'valid-token');
      return Response.json({success:true,action:'login',hostname:'www.rebur.test'});
    },
  });
  assert.equal(called,true);
});

test('Turnstile fails closed when required configuration is missing',async()=>{
  await assert.rejects(verifyTurnstile(request,null,'login',{
    secret:'',siteKey:'',required:true,
  }),error=>error.status===503&&error.code==='turnstile_unavailable');
});

test('Turnstile may be omitted in non-production environments',async()=>{
  await verifyTurnstile(request,null,'login',{secret:'',siteKey:'',required:false});
});
