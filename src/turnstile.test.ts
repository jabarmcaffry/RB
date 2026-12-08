import assert from 'node:assert/strict';
import test from 'node:test';
import {getTurnstileToken,prepareTurnstile} from './turnstile';

test('preloads Turnstile and renders without the unsupported size option',async()=>{
  const originalFetch=globalThis.fetch;
  const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  const originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  let configRequests=0;
  let scriptLoads=0;
  let script:{src?:string;async?:boolean;defer?:boolean;onload?:()=>void;onerror?:()=>void;style:Record<string,string>;remove:()=>void}={style:{},remove(){}};
  let options:Parameters<NonNullable<Window['turnstile']>['render']>[1]|undefined;
  const turnstile:NonNullable<Window['turnstile']>={
    render(_container,renderOptions){options=renderOptions;return 'widget';},
    execute(){options?.callback('test-token');},
    remove(){},
  };
  const browserWindow:{turnstile?:NonNullable<Window['turnstile']>;setTimeout:typeof setTimeout;clearTimeout:typeof clearTimeout}={setTimeout,clearTimeout};
  globalThis.fetch=async()=>{configRequests++;return new Response(JSON.stringify({turnstileSiteKey:'test-site-key',turnstileRequired:true}),{headers:{'content-type':'application/json'}});};
  Object.defineProperty(globalThis,'window',{configurable:true,value:browserWindow});
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>script,head:{appendChild(){scriptLoads++;browserWindow.turnstile=turnstile;script.onload?.();}},body:{appendChild(){}}}});
  try{
    await prepareTurnstile();
    assert.equal(configRequests,1);
    assert.equal(scriptLoads,1);
    assert.equal(await getTurnstileToken('search'),'test-token');
    assert.equal(configRequests,1);
    assert.equal(scriptLoads,1);
    assert.ok(options);
    assert.equal('size'in options,false);
  }finally{
    globalThis.fetch=originalFetch;
    if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);
    else Reflect.deleteProperty(globalThis,'window');
    if(originalDocument)Object.defineProperty(globalThis,'document',originalDocument);
    else Reflect.deleteProperty(globalThis,'document');
  }
});
