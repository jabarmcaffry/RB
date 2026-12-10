import test from 'node:test';
import assert from 'node:assert/strict';
import {privacyRequirements,privacyState,privacyConsentVersion} from './privacy-policy.mjs';
import {normalizeLocation} from './location-normalization.mjs';
import {downloadLiteDatabase} from '../../infrastructure/geolocation.mjs';
import {gzipSync} from 'node:zlib';

const now=new Date('2026-11-24T12:00:00Z');
const rules=region=>privacyRequirements({status:'resolved',region},now);
const teen={birth_date:'2011-06-26'};
const granted={granted:true,noticeVersion:privacyConsentVersion};
test('ordinary teens retain normal preferences; current California and New York rules remain separate',()=>{
  const tennessee=privacyState(teen,{},rules('US-TN'),now);
  assert.equal(tennessee.personalizationRestricted,false);
  assert.equal(tennessee.activityRestricted,false);
  assert.equal(tennessee.autoplayRestricted,false);
  assert.equal(tennessee.requiresConsent,false);
  const california=privacyState(teen,{},rules('US-CA'),now);
  assert.equal(california.personalizationRestricted,true);
  assert.equal(california.analyticsRestricted,false);
  assert.equal(california.activityRestricted,false);
  assert.equal(california.autoplayRestricted,false);
  assert.equal(california.personalizationReason,'parent_required');
  assert.equal(privacyState(teen,{personalization:granted},rules('US-CA'),now).personalizationRestricted,true,'A teen checkbox cannot replace verified parental consent');
  const ny=privacyState(teen,{},rules('US-NY'),now);
  assert.equal(ny.activityRestricted,true);
  assert.equal(ny.requiresConsent,true);
  const personal=privacyState(teen,{personalization:granted},rules('US-NY'),now);
  assert.equal(personal.personalizationRestricted,false);
  assert.equal(personal.analyticsRestricted,true);
  const analytics=privacyState(teen,{analytics:granted},rules('US-NY'),now);
  assert.equal(analytics.personalizationRestricted,true);
  assert.equal(analytics.analyticsRestricted,false);
  assert.equal(analytics.activityRestricted,false);
  assert.equal(privacyState(teen,{analytics:{...granted,noticeVersion:'outdated'}},rules('US-NY'),now).analyticsRestricted,true);
});
test('unknown location is represented explicitly, opt-outs are respected, and future dates do not activate draft rules',()=>{
  const unknown=privacyState(teen,{},privacyRequirements({status:'unknown'}),now);
  assert.equal(unknown.personalizationReason,'location_unknown');
  assert.equal(unknown.autoplayRestricted,false);
  const adult=privacyState({birth_date:'2000-01-01'},{analytics:{granted:false}},rules('US-NY'),now);
  assert.equal(adult.requiresConsent,false);assert.equal(adult.personalizationRestricted,false);assert.equal(adult.analyticsRestricted,true);
  const future=privacyRequirements({status:'resolved',region:'US-CA'},new Date('2030-01-01'));
  assert.equal(future.minorAutoplayProhibited,false,'Future legislation requires a reviewed implementation, not an automatic date switch');
});
test('licensed database format resolves state names without trusting request location claims',()=>{
  assert.equal(normalizeLocation({country:{iso_code:'US'},subdivisions:[{names:{en:'California'}}]}).subdivisions[0].iso_code,'CA');
  assert.equal(normalizeLocation({country:{iso_code:'US'},subdivisions:[{names:{en:'New York'}}]}).subdivisions[0].iso_code,'NY');
  assert.equal(normalizeLocation({country:{iso_code:'CA'},subdivisions:[{names:{en:'Québec'}}]}).subdivisions[0].iso_code,'QC');
  assert.equal(normalizeLocation({country:{iso_code:'US'}}).subdivisions,undefined);
});
test('location database download is bounded to a fixed provider and transmits no visitor IP',async()=>{
  const raw=Buffer.from('test database bytes');let target;
  const result=await downloadLiteDatabase(now,async(url,options)=>{target=url;assert.equal(options.redirect,'error');assert.equal(options.headers,undefined);return new Response(gzipSync(raw));});
  assert.equal(target,'https://download.db-ip.com/free/dbip-city-lite-2026-11.mmdb.gz');
  assert.deepEqual(result,raw);
});
