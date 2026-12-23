import assert from 'node:assert/strict';
import test from 'node:test';
import {linkedTextParts,safeExternalHref,shortenLinkText,shortenLinksInText} from './links';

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

test('long links are cut with an ellipsis and lose the protocol and www',()=>{
  assert.equal(shortenLinkText('https://www.example.com/'),'example.com');
  assert.equal(shortenLinkText('http://rebur.net/blog'),'rebur.net/blog');
  assert.equal(shortenLinkText('https://example.com/a/very/long/path/that/keeps/going/forever?x=1'),'example.com/a/very/long/path/…');
  assert.equal(shortenLinkText('https://example.com/a/very/long/path/that/keeps/going/forever?x=1').length,30);
  assert.equal(shortenLinksInText('Read https://example.com/a/very/long/path/that/keeps/going now.'),'Read example.com/a/very/long/path/… now.');
  assert.equal(shortenLinksInText('No links here.'),'No links here.');
});
