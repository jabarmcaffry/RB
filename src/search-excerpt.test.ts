import test from 'node:test';
import assert from 'node:assert/strict';
import {searchExcerpt} from './search';
const text=(parts:ReturnType<typeof searchExcerpt>)=>parts.map(part=>part.text).join('');
const hits=(parts:ReturnType<typeof searchExcerpt>)=>parts.filter(part=>part.match).map(part=>part.text);
test('search excerpts find late matches and collapse authored whitespace',()=>{
  const body='Opening paragraph. '.repeat(40)+'\n\nCollege debt changed my choices.\nI paid it off.';
  const parts=searchExcerpt(body,'college debt');
  assert.deepEqual(hits(parts),['College','debt']);
  assert.ok(text(parts).startsWith('… '));
  assert.ok(!text(parts).includes('\n'));
  assert.ok(text(parts).includes('College debt changed my choices. I paid it off.'));
});
test('excerpts prefer a passage covering more of the query',()=>{
  const body='College was fun. '+'Unrelated introduction. '.repeat(40)+'College debt changed my choices.';
  const parts=searchExcerpt(body,'college debt');
  assert.deepEqual(hits(parts),['College','debt']);
  assert.ok(!text(parts).includes('was fun'));
});
test('highlights match ranking normalization and whole words without interpreting markup',()=>{
  assert.deepEqual(hits(searchExcerpt('Café CAFE cafeteria <script>café</script>','cafe')),['Café','CAFE','café']);
  assert.deepEqual(hits(searchExcerpt('Debt and debt-free choices.','what about DEBT?')),['Debt','debt']);
  assert.equal(text(searchExcerpt('One\n\nparagraph.','missing')),'One paragraph.');
  assert.equal(text(searchExcerpt('Short college debt.','college debt')),'Short college debt.');
  assert.equal(text(searchExcerpt('','college')),'');
});
