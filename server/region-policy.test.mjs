import assert from 'node:assert/strict';
import test from 'node:test';
import {assertAccountRegion,connectionIp,configureRegionPolicy,createRegionPolicy} from './region-policy.mjs';

function request({edge,peer='2001:db8::1'}={}){
  return {
    headers:{'cf-connecting-ip':edge,'cf-ipcountry':'US','x-forwarded-for':'192.0.2.1','x-region':'US-OR'},
    socket:{remoteAddress:peer},
  };
}

test('uses the trusted Render header or the direct connection, never forwarded location claims',()=>{
  const incoming=request({edge:'203.0.113.10'});
  assert.equal(connectionIp(incoming,true),'203.0.113.10');
  assert.equal(connectionIp(incoming,false),'2001:db8::1');
  assert.equal(connectionIp(request(),true),null);
  assert.equal(connectionIp(request({edge:'203.0.113.10, 192.0.2.1'}),true),null);
  assert.equal(connectionIp(request({edge:['203.0.113.10','192.0.2.1']}),true),null);
});

test('checks the current country and subdivision and honors the reviewed rollout',async()=>{
  const cities=new Map([
    ['192.0.2.1',{country:{iso_code:'US'},subdivisions:[{iso_code:'OR'}]}],
    ['192.0.2.2',{country:{iso_code:'US'},subdivisions:[{iso_code:'TN'}]}],
    ['192.0.2.3',{country:{iso_code:'AU'},subdivisions:[{iso_code:'NSW'}]}],
    ['192.0.2.4',{country:{iso_code:'US'}}],
    ['192.0.2.5',{country:{iso_code:'CA'},subdivisions:[{iso_code:'ON'}]}],
    ['192.0.2.6',{country:{iso_code:'CA'},subdivisions:[{iso_code:'QC'}]}],
  ]);
  let lookups=0;
  const policy=createRegionPolicy({regions:'US-OR,US-TN,AU-NSW,CA-ON',renderIngress:true,lookup:ip=>{lookups++;return cities.get(ip);}});
  policy.run(request(),()=>{});
  assert.equal(lookups,0,'guest requests can skip the lookup');
  await policy.run(request({edge:'192.0.2.1'}),async()=>{
    assert.equal(assertAccountRegion(),13);
    await Promise.resolve();
    assertAccountRegion();
  });
  assert.equal(lookups,1,'the lookup is scoped to a request');
  assert.equal(policy.run(request({edge:'192.0.2.2'}),assertAccountRegion),13);
  assert.equal(policy.run(request({edge:'192.0.2.3'}),assertAccountRegion),16);
  assert.equal(policy.run(request({edge:'192.0.2.5'}),assertAccountRegion),13);
  assert.throws(()=>policy.run(request({edge:'192.0.2.6'}),assertAccountRegion),{code:'region_unavailable',status:403});
  const quebec=createRegionPolicy({regions:'CA-QC',lookup:()=>cities.get('192.0.2.6')});
  assert.equal(quebec.run(request(),assertAccountRegion),13,'Consent ages from another jurisdiction are not automatically a higher signup floor');
  for(const edge of ['192.0.2.4','192.0.2.7',undefined]){
    assert.throws(()=>policy.run(request({edge}),assertAccountRegion),{code:'region_unconfirmed',status:403});
  }
});

test('missing, invalid, or unavailable configuration does not enable accounts',()=>{
  const lookup=()=>{throw new Error('Database unavailable');};
  for(const regions of ['', 'US', 'CA', 'US-OR,worldwide', 'US-OR']){
    const policy=createRegionPolicy({regions,lookup});
    assert.throws(()=>policy.run(request(),assertAccountRegion),{code:'region_check_unavailable',status:503});
  }
});

test('an unconfigured production region service does not lock out ordinary sign-in',t=>{
  t.mock.method(console,'error',()=>{});
  const policy=configureRegionPolicy({NODE_ENV:'production',RENDER:'true',REBUR_GEOIP_SOURCE:'disabled'});
  assert.doesNotThrow(()=>policy.run(request(),assertAccountRegion));
  const configured=configureRegionPolicy({NODE_ENV:'production',RENDER:'true',REBUR_ACCOUNT_REGIONS:'US-TN',REBUR_GEOIP_SOURCE:'disabled'});
  assert.throws(()=>configured.run(request({edge:'192.0.2.1'}),assertAccountRegion),{code:'region_check_unavailable',status:503});
});
