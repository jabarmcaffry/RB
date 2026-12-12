import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {PersonName} from './PersonName';

test('PersonName shows an accessible verification badge only for verified profiles',()=>{
  const person={id:'person-1',name:'Verified Person',username:'verified',bio:'',color:'sage'};
  const ordinary=renderToStaticMarkup(createElement(PersonName,{person}));
  assert.doesNotMatch(ordinary,/verified-badge/);
  const verified=renderToStaticMarkup(createElement(PersonName,{person:{...person,verified:true}}));
  assert.match(verified,/class="verified-badge"/);
  assert.match(verified,/aria-label="Verified account"/);
});
