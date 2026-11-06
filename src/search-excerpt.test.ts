import test from 'node:test';
import assert from 'node:assert/strict';
import {searchExcerpt} from './search';
const text=(parts:ReturnType<typeof searchExcerpt>)=>parts.map(part=>part.text).join('');
const hits=(parts:ReturnType<typeof searchExcerpt>)=>parts.filter(part=>part.match).map(part=>part.text);
test('search excerpts find late matches and preserve authored line breaks',()=>{
  const body='Opening paragraph. '.repeat(40)+'\n\nCollege debt changed my choices.\nI paid it off.';
  const parts=searchExcerpt(body,'college debt');
  assert.deepEqual(hits(parts),['College','debt']);
  assert.ok(text(parts).startsWith('...'));
  assert.ok(text(parts).includes('College debt changed my choices.\nI paid it off.'));
});
test('excerpts prefer a passage covering more of the query',()=>{
  const body='College was fun. '+'Unrelated introduction. '.repeat(40)+'College debt changed my choices.';
  const parts=searchExcerpt(body,'college debt');
  assert.deepEqual(hits(parts),['College','debt']);
  assert.ok(!text(parts).includes('was fun'));
});
test('tight excerpts stay near a late match instead of showing distant filler',()=>{
  const body='Bla bla bla bla bla bla bla. '.repeat(6)+'After comparing a few options, solar panels seem like the best next step. '+'Bla bla bla bla bla.';
  const parts=searchExcerpt(body,'solar panels',6);
  assert.deepEqual(hits(parts),['solar','panels']);
  assert.ok(text(parts).startsWith('...'));
  assert.ok(text(parts).includes('a few options, solar panels'));
  assert.ok(!text(parts).includes('Bla bla bla bla bla bla bla.'));
});
test('highlights match ranking normalization and whole words without interpreting markup',()=>{
  assert.deepEqual(hits(searchExcerpt('Café CAFE cafeteria <script>café</script>','cafe')),['Café','CAFE','café']);
  assert.deepEqual(hits(searchExcerpt('Debt and debt-free choices.','what about DEBT?')),['Debt','debt']);
  assert.deepEqual(hits(searchExcerpt('What matters is how you begin.','what how')),['What','how']);
  assert.equal(text(searchExcerpt('One\n\nparagraph.','missing')),'One\n\nparagraph.');
  assert.equal(text(searchExcerpt('One\t two\nparagraph.','missing')),'One two\nparagraph.');
  assert.equal(text(searchExcerpt('Short college debt.','college debt')),'Short college debt.');
  assert.equal(text(searchExcerpt('','college')),'');
});
test('excerpts backfill at the end and balance context around middle matches',()=>{
  const prefix=Array.from({length:50},(_,i)=>`before${i}`).join(' ');
  const suffix=Array.from({length:50},(_,i)=>`after${i}`).join(' ');
  const end=text(searchExcerpt(prefix+' college','college',12));
  assert.ok(end.includes('before39'));assert.ok(end.endsWith('college'));
  const start=text(searchExcerpt('college '+suffix,'college',12));
  assert.ok(start.startsWith('college after0'));assert.ok(start.includes('after10'));
  const middle=text(searchExcerpt(prefix+' college '+suffix,'college',12));
  assert.ok(middle.includes('before44'));assert.ok(middle.includes('after4'));
  assert.ok(middle.startsWith('...'));assert.ok(middle.endsWith('...'));
});
test('excerpts attach continuation dots to a final period',()=>{
  assert.equal(text(searchExcerpt('Relevant. More content follows.','relevant',1)),'Relevant...');
  assert.equal(text(searchExcerpt('Relevant.\n\nMore content follows.','relevant',1)),'Relevant...');
  assert.equal(text(searchExcerpt('Relevant\n\nMore content follows.','relevant',1)),'Relevant...');
  assert.equal(text(searchExcerpt('Relevant, more content follows.','relevant',1)),'Relevant,...');
});
test('excerpts trim irrelevant opening lines and begin at relevant line boundaries',()=>{
  const original=[
    "I've been working for six months now.",
    '',
    'My schedule has been pretty exhausting lately.',
    '',
    'I usually spend my weekends playing games.',
    '',
    "One thing I've learned is that the best way to save money is to automate your savings.",
    '',
    'I transfer money into my savings account as soon as I get paid.',
    '',
    'It stops me from spending money I meant to save.',
  ].join('\n');
  const preview=text(searchExcerpt(original,'best way to save money'));
  assert.ok(preview.startsWith('...One thing'));
  assert.ok(!preview.includes("I've been working"));
  assert.ok(!preview.includes('pretty exhausting'));
  assert.ok(!preview.includes('playing games'));
  assert.ok(preview.includes('\nI transfer money into my savings'));
  assert.equal(original.startsWith("I've been working"),true);
});
