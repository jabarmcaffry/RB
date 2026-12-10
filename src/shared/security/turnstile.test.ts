import assert from 'node:assert/strict';
import test from 'node:test';
import {getTurnstileToken,prepareTurnstile} from './turnstile';

test('renders Turnstile in the provided mount slot without an unsupported size option',async()=>{
  const originalFetch=globalThis.fetch;
  const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  const originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  let configRequests=0;
  let scriptLoads=0;
  type FakeElement={src?:string;async?:boolean;defer?:boolean;onload?:()=>void;onerror?:()=>void;style:Record<string,string>;className?:string;id?:string;textContent?:string;attributes:Record<string,string>;children:FakeElement[];removed:boolean;isConnected:boolean;parentElement?:FakeElement|null;setAttribute:(name:string,value:string)=>void;append:(...children:FakeElement[])=>void;appendChild:(child:FakeElement)=>void;remove:()=>void};
  const element=():FakeElement=>({style:{},attributes:{},children:[],removed:false,isConnected:true,parentElement:null,setAttribute(name,value){this.attributes[name]=value;},append(...children){for(const child of children)this.appendChild(child);},appendChild(child){child.parentElement=this;this.children.push(child);},remove(){this.removed=true;}});
  let script:FakeElement={...element()};
  let mountedSection:FakeElement|undefined;
  let mountedWidgetContainer:FakeElement|undefined;
  let bodyMounts=0;
  const mountSlot=element();
  mountSlot.appendChild=child=>{child.parentElement=mountSlot;mountSlot.children.push(child);mountedSection=child;};
  let options:Parameters<NonNullable<Window['turnstile']>['render']>[1]|undefined;
  const turnstile:NonNullable<Window['turnstile']>={
    render(container,renderOptions){mountedWidgetContainer=container as unknown as FakeElement;options=renderOptions;return 'widget';},
    execute(){options?.callback('test-token');},
    remove(){},
  };
  const browserWindow:{turnstile?:NonNullable<Window['turnstile']>;setTimeout:typeof setTimeout;clearTimeout:typeof clearTimeout}={setTimeout,clearTimeout};
  const browserDocument={createElement:(tag:string)=>tag==='script'?script:element(),head:{appendChild(){scriptLoads++;browserWindow.turnstile=turnstile;script.onload?.();}},body:{appendChild(){bodyMounts++;}}};
  globalThis.fetch=async()=>{configRequests++;return new Response(JSON.stringify({turnstileSiteKey:'test-site-key',turnstileRequired:true}),{headers:{'content-type':'application/json'}});};
  Object.defineProperty(globalThis,'window',{configurable:true,value:browserWindow});
  Object.defineProperty(globalThis,'document',{configurable:true,value:browserDocument});
  try{
    await prepareTurnstile();
    assert.equal(configRequests,1);
    assert.equal(scriptLoads,1);
    assert.equal(await getTurnstileToken('search',undefined,mountSlot as unknown as HTMLElement),'test-token');
    const firstSection=mountedSection;
    assert.equal(await getTurnstileToken('signup',undefined,mountSlot as unknown as HTMLElement),'test-token');
    assert.equal(configRequests,1);
    assert.equal(scriptLoads,1);
    assert.ok(options);
    assert.equal('size'in options,false);
    assert.equal(options?.appearance,'execute');
    assert.equal(mountedSection?.className,'turnstile-verification-section');
    assert.equal(mountedSection?.children[0].className,'turnstile-verification-card');
    assert.equal(mountedSection?.children[0].children[1].className,'turnstile-verification-widget');
    assert.equal(mountedSection?.parentElement,mountSlot);
    assert.equal(mountedWidgetContainer?.parentElement,mountedSection?.children[0]);
    assert.equal(bodyMounts,0);
    assert.equal(firstSection?.removed,true);
    assert.equal(typeof options?.['before-interactive-callback'],'function');
    assert.equal(mountedSection?.removed,true);
    await assert.rejects(getTurnstileToken('signup'),/Verification could not be displayed/);
    assert.equal(bodyMounts,0);
  }finally{
    globalThis.fetch=originalFetch;
    if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);
    else Reflect.deleteProperty(globalThis,'window');
    if(originalDocument)Object.defineProperty(globalThis,'document',originalDocument);
    else Reflect.deleteProperty(globalThis,'document');
  }
});
