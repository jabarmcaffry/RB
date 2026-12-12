import assert from 'node:assert/strict';
import test from 'node:test';
import {linkedTextParts,safeExternalHref} from './links';

test('linkifies HTTP(S), www, and bare domains while preserving punctuation',()=>{
  assert.deepEqual(linkedTextParts('See https://example.com/a?q=1, then www.rebur.net!'),[
    {text:'See '},{text:'https://example.com/a?q=1',href:'https://example.com/a?q=1'},
    {text:', then '},{text:'www.rebur.net',href:'https://www.rebur.net/'},{text:'!'},
  ]);
  assert.deepEqual(linkedTextParts('Read example.org/docs.'),[
    {text:'Read '},{text:'example.org/docs',href:'https://example.org/docs'},{text:'.'},
  ]);
});

test('does not treat email domains as links and rejects unsafe URL protocols or credentials',()=>{
  assert.deepEqual(linkedTextParts('mail me at person@example.com'),[{text:'mail me at person@example.com'}]);
  assert.equal(safeExternalHref('javascript:alert(1)'),null);
  assert.equal(safeExternalHref('https://user:pass@example.com'),null);
  assert.equal(safeExternalHref('https://example.com'), 'https://example.com/');
});
