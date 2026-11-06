import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {localTestingEnabled,rejectLocalTesting} from './local-testing.mjs';

test('local testing is disabled by default for deployments and explicitly enabled for preview or development',()=>{
  assert.equal(localTestingEnabled(),false);
  assert.equal(localTestingEnabled({},true),true);
  for(const name of ['preview','development']){
    assert.equal(localTestingEnabled({REBUR_DEPLOY_ENV:name}),true);
  }
  for(const name of ['production','staging','true','Preview']){
    assert.equal(localTestingEnabled({REBUR_DEPLOY_ENV:name}),false);
    assert.equal(localTestingEnabled({REBUR_DEPLOY_ENV:name},true),false);
  }
});

test('production rejects local deep links before the SPA fallback while public routes and opted-in previews work',async()=>{
  for(const enabled of [false,true]){
    const server=createServer((request,response)=>{
      if(rejectLocalTesting(request,response,enabled))return;
      response.end('Application shell');
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin=`http://127.0.0.1:${server.address().port}`;
    try{
      for(const path of ['/local','/local/','/local/for-you','/local/@maya/p/example?reply=example','/%6cocal/settings','/local%2fsettings']){
        for(const method of ['GET','HEAD']){
          const response=await fetch(origin+path,{method});
          assert.equal(response.status,enabled?200:404,`${method} ${path}`);
          if(!enabled)assert.equal(response.headers.get('cache-control'),'no-store');
          assert.equal(await response.text(),method==='HEAD'?'':enabled?'Application shell':'Page not found');
        }
      }
      for(const path of ['/','/for-you','/@maya','/locality','/api/health']){
        const response=await fetch(origin+path);
        assert.equal(response.status,200,path);
        assert.equal(await response.text(),'Application shell');
      }
    }finally{await new Promise(resolve=>server.close(resolve));}
  }
});
