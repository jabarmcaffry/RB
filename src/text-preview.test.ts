import assert from 'node:assert/strict';
import test from 'node:test';
import {appendEllipsis,fitPreviewText,previewRuns} from './text-preview';

test('continuation dots attach to text and normalize existing dots',()=>{
  for(const ending of ['word','word.','word..','word...','word......','word…','word.  ','word\n\n...','word.\n\n...','word.. …']){
    assert.equal(appendEllipsis(ending),'word...');
  }
  assert.equal(appendEllipsis('question?'),'question?...');
  assert.equal(appendEllipsis('excited!'),'excited!...');
  assert.equal(appendEllipsis('a,b,'),'a,b,...');
});

test('the last word and dots remain in one nonwrapping run across highlighted text',()=>{
  const runs=previewRuns([{text:'Earlier text final',match:false},{text:'word',match:true},{text:'?...',match:false}]);
  assert.equal(runs.at(-1)?.attached,true);
  assert.equal(runs.at(-1)?.parts.map(part=>part.text).join(''),'finalword?...');
  assert.equal(runs.at(-1)?.parts.find(part=>part.match)?.text,'word');
  const excerpt=previewRuns([{text:'...First word last...',match:false}]);
  assert.ok(excerpt[0].attached);
  assert.equal(excerpt[0].parts[0].text,'...First');
  assert.equal(excerpt.at(-1)?.parts[0].text,'last...');
});

test('fitting preserves complete text and blank lines and keeps unicode graphemes whole',()=>{
  const text='First.\n\nSecond.';
  assert.equal(fitPreviewText(text,()=>true),text);
  assert.equal(fitPreviewText('First...\n\nMore words',candidate=>candidate.length<=8),'First...');
  assert.equal(fitPreviewText('👩🏽‍💻👩🏽‍💻👩🏽‍💻',candidate=>Array.from(candidate).length<=8),'👩🏽‍💻...');
});
