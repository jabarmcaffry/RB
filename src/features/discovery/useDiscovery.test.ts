import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import test from 'node:test';
import {useDiscovery} from './useDiscovery';

function initialSearchMarkup(browser:boolean){
  const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  if(browser)Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{pathname:'/',hostname:'www.rebur.net'}}});
  else Reflect.deleteProperty(globalThis,'window');
  try{
    function SearchStatus(){
      const {loading}=useDiscovery({page:'search',query:'test',viewer:null,onContent:()=>{}});
      return createElement('p',null,loading?'Searching…':'0 results');
    }
    return renderToStaticMarkup(createElement(SearchStatus));
  }finally{
    if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);
    else Reflect.deleteProperty(globalThis,'window');
  }
}

test('search status matches between server render and the first browser render',()=>{
  assert.equal(initialSearchMarkup(true),initialSearchMarkup(false));
});
