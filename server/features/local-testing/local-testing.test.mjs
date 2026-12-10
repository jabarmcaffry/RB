import test from 'node:test';
import assert from 'node:assert/strict';
import {localTestingEnabled,rejectLocalTesting} from './local-testing.mjs';

function request(path,method,enabled){
  let status=0,responseHeaders={},body='';
  const response={
    writeHead(code,headers={}){status=code;responseHeaders={...headers};},
    end(value){if(value!==undefined)body+=Buffer.isBuffer(value)?value.toString():String(value);},
  };
  const handled=rejectLocalTesting({url:path,method},response,enabled);
  if(!handled){response.writeHead(200);response.end(method==='HEAD'?undefined:'Application shell');}
  return {handled,status,headers:{get(name){return responseHeaders[name.toLowerCase()]??null;}},text:()=>body};
}

test('local testing is disabled by default for deployments and explicitly enabled for preview or development',()=>{
  assert.equal(localTestingEnabled(),false);
  assert.equal(localTestingEnabled({},true),true);
  for(const name of ['preview','development'])assert.equal(localTestingEnabled({REBUR_DEPLOY_ENV:name}),true);
  for(const name of ['production','staging','true','Preview']){
    assert.equal(localTestingEnabled({REBUR_DEPLOY_ENV:name}),false);
    assert.equal(localTestingEnabled({REBUR_DEPLOY_ENV:name},true),false);
  }
});

test('production rejects local deep links before the SPA fallback while public routes and opted-in previews work',()=>{
  for(const enabled of [false,true]){
    for(const path of ['/local','/local/','/local/for-you','/local/@maya/p/example?reply=example','/%6cocal/settings','/local%2fsettings']){
      for(const method of ['GET','HEAD']){
        const response=request(path,method,enabled);
        assert.equal(response.status,enabled?200:404,method+' '+path);
        if(!enabled)assert.equal(response.headers.get('cache-control'),'no-store');
        assert.equal(response.text(),method==='HEAD'?'':enabled?'Application shell':'Page not found');
      }
    }
    for(const path of ['/','/for-you','/@maya','/locality','/api/health']){
      const response=request(path,'GET',enabled);
      assert.equal(response.status,200,path);
      assert.equal(response.text(),'Application shell');
    }
  }
});
