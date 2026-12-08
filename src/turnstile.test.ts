import assert from 'node:assert/strict';
import test from 'node:test';
import {getTurnstileToken,prepareTurnstile} from './turnstile';

test('preloads Turnstile and renders without the unsupported size option',async()=>{
  const originalFetch=globalThis.fetch;
  const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  const originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  let configRequests=0;
  let scriptLoads=0;
  type FakeElement={src?:string;async?:boolean;defer?:boolean;onload?:()=>void;onerror?:()=>void;style:Record<string,string>;className?:string;id?:string;textContent?:string;attributes:Record<string,string>;children:FakeElement[];removed:boolean;setAttribute:(name:string,value:string)=>void;append:(...children:FakeElement[])=>void;appendChild:(child:FakeElement)=>void;remove:()=>void};
  const element=():FakeElement=>({style:{},attributes:{},children:[],removed:false,setAttribute(name,value){this.attributes[name]=value;},append(...children){this.children.push(...children);},appendChild(child){this.children.push(child);},remove(){this.removed=true;}});
  let script:FakeElement={...element()};
  let mountedSection:FakeElement|undefined;
  let options:Parameters<NonNullable<Window['turnstile']>['render']>[1]|undefined;
  const turnstile:NonNullable<Window['turnstile']>={
    render(_container,renderOptions){options=renderOptions;return 'widget';},
    execute(){options?.callback('test-token');},
    remove(){},
  };
  const browserWindow:{turnstile?:NonNullable<Window['turnstile']>;setTimeout:typeof setTimeout;clearTimeout:typeof clearTimeout}={setTimeout,clearTimeout};
  globalThis.fetch=async()=>{configRequests++;return new Response(JSON.stringify({turnstileSiteKey:'test-site-key',turnstileRequired:true}),{headers:{'content-type':'application/json'}});};
  Object.defineProperty(globalThis,'window',{configurable:true,value:browserWindow});
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:(tag:string)=>tag==='script'?script:element(),head:{appendChild(){scriptLoads++;browserWindow.turnstile=turnstile;script.onload?.();}},body:{appendChild(child:FakeElement){mountedSection=child;}}}});
  try{
    await prepareTurnstile();
    assert.equal(configRequests,1);
    assert.equal(scriptLoads,1);
    assert.equal(await getTurnstileToken('search'),'test-token');
    assert.equal(configRequests,1);
    assert.equal(scriptLoads,1);
    assert.ok(options);
    assert.equal('size'in options,false);
    assert.equal(options?.appearance,'execute');
    assert.equal(mountedSection?.className,'turnstile-verification-section');
    assert.equal(mountedSection?.children[0].className,'turnstile-verification-card');
    assert.equal(mountedSection?.children[0].children[1].className,'turnstile-verification-widget');
    assert.equal(typeof options?.['before-interactive-callback'],'function');
    assert.equal(mountedSection?.removed,true);
  }finally{
    globalThis.fetch=originalFetch;
    if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);
    else Reflect.deleteProperty(globalThis,'window');
    if(originalDocument)Object.defineProperty(globalThis,'document',originalDocument);
    else Reflect.deleteProperty(globalThis,'document');
  }
});
