import test from 'node:test';
import assert from 'node:assert/strict';
import {appFetch,isLocalPath,isPublicServer} from '../../shared/runtime/app-mode';
import {freshLocalData,loadLocalData,LOCAL_DATA_KEY} from './local-data';
import {readRoute,routeHref} from '../../shared/routing/navigation';

test('local deep links stay under /local, including profiles, search, and canonical post URLs',()=>{
  const data=freshLocalData();
  for(const target of [{page:'for-you',value:''},{page:'following',value:''},{page:'home',value:''},{page:'search',value:'test words'},{page:'profile',value:'maya'},{page:'post',value:data.posts[0].id},{page:'settings',value:'privacy'}]){
    const href=routeHref(data,target,'/local');
    assert.ok(isLocalPath(href.split('?')[0]),href);
    const url=new URL(href,'https://www.rebur.co');
    const route=readRoute(data,url);
    assert.equal(route.page,target.page,href);
    assert.equal(route.value,target.value,href);
  }
  assert.equal(isLocalPath('/locality'),false);
  assert.equal(isLocalPath('/local'),true);
  assert.equal(isLocalPath('/local/'),true);
  assert.deepEqual(readRoute(data,{pathname:'/local/saved',search:'',hash:''}),{page:'not-found',value:''});
  assert.equal(routeHref(data,{page:'saved',value:''},'/local'),'/local/404?from=%2Flocal%2Fsaved');
  assert.equal(routeHref(data,{page:'for-you',value:''}),'/');
});

test('local mode on the production hostname rejects every service request before fetch',async()=>{
  const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  const previousFetch=globalThis.fetch;
  let requests=0;
  Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hostname:'www.rebur.co',pathname:'/local/settings/security'}}});
  globalThis.fetch=async()=>{requests++;return new Response('{}');};
  try{
    assert.equal(isPublicServer(),false);
    for(const path of ['/api/auth/session','/api/posts','/api/reports','/api/auth/logout','/api/account/push-key','https://upload.example.test/private']){
      await assert.rejects(appFetch(path,{method:'POST'}),/Local testing never connects/);
    }
    assert.equal(requests,0);
    Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hostname:'www.rebur.co',pathname:'/'}}});
    assert.equal(isPublicServer(),true);
    await appFetch('/api/auth/session');
    assert.equal(requests,1);
    Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hostname:'preview.rebur.test',pathname:'/search'}}});
    assert.equal(isPublicServer(),true);
    Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hostname:'preview.rebur.test',pathname:'/local/search'}}});
    assert.equal(isPublicServer(),false);
  }finally{
    globalThis.fetch=previousFetch;
    if(previousWindow)Object.defineProperty(globalThis,'window',previousWindow);else Reflect.deleteProperty(globalThis,'window');
  }
});

test('sandbox profiles, media metadata, and activity restore independently of live/legacy storage',()=>{
  const previousStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const stored=new Map<string,string>([['rebur.local.v1','invalid live legacy data']]);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>stored.get(key)??null}});
  try{
    const data=loadLocalData().data;
    assert.equal(data.current,'local-tester');
    assert.equal(data.posts.length,9);
    data.current='maya';
    data.posts.unshift({id:'test-post',author:'maya',text:'Local only',topic:'',created:Date.now(),attachments:[{id:'local-image',name:'test.png',kind:'image'}]});
    data.likes['test-post']=['local-tester'];
    stored.set(LOCAL_DATA_KEY,JSON.stringify(data));
    const restored=loadLocalData();
    assert.equal(restored.warning,undefined);
    assert.equal(restored.data.current,'maya');
    assert.equal(restored.data.posts[0].attachments?.[0].id,'local-image');
    assert.deepEqual(restored.data.likes['test-post'],['local-tester']);
    assert.equal(stored.get('rebur.local.v1'),'invalid live legacy data');
    stored.set(LOCAL_DATA_KEY,'damaged');
    assert.ok(loadLocalData().warning);
    assert.equal(stored.get(LOCAL_DATA_KEY),'damaged');
  }finally{
    if(previousStorage)Object.defineProperty(globalThis,'localStorage',previousStorage);else Reflect.deleteProperty(globalThis,'localStorage');
  }
});
