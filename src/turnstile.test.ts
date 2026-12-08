import assert from 'node:assert/strict';
import test from 'node:test';
import {getTurnstileToken} from './turnstile';

test('renders invisible Turnstile without the unsupported size option',async()=>{
  const originalFetch=globalThis.fetch;
  const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  const originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  let options:Parameters<NonNullable<Window['turnstile']>['render']>[1]|undefined;
  const turnstile:NonNullable<Window['turnstile']>={
    render(_container,renderOptions){options=renderOptions;return 'widget';},
    execute(){options?.callback('test-token');},
    remove(){},
  };
  globalThis.fetch=async()=>new Response(JSON.stringify({turnstileSiteKey:'test-site-key',turnstileRequired:true}),{headers:{'content-type':'application/json'}});
  Object.defineProperty(globalThis,'window',{configurable:true,value:{turnstile,setTimeout,clearTimeout}});
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({style:{},remove(){}}),body:{appendChild(){}}}});
  try{
    assert.equal(await getTurnstileToken('search'),'test-token');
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
