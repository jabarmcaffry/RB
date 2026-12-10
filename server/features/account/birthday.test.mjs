import assert from 'node:assert/strict';
import test from 'node:test';
import {checkBirthday} from './birthday.mjs';

test('birthday eligibility starts on the thirteenth birthday and requires a real date',()=>{
  const now=new Date('2026-11-08T12:00:00Z');
  assert.equal(checkBirthday('2013-11-08',now),'eligible');
  assert.equal(checkBirthday('2013-11-09',now),'underage');
  assert.equal(checkBirthday('2012-02-29',now),'eligible');
  assert.equal(checkBirthday('2012-11-08',now,14),'eligible');
  assert.equal(checkBirthday('2012-11-09',now,14),'underage');
  assert.equal(checkBirthday('2010-11-08',now,16),'eligible');
  assert.equal(checkBirthday('2010-11-09',now,16),'underage');
  for(const invalid of [null,20261108,'','0000-01-01','2013-02-29','2013-11-31','2013-00-01','2026-11-09','11/08/2013']){
    assert.equal(checkBirthday(invalid,now),'invalid');
  }
});
