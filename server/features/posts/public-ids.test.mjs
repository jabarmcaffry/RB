import test from 'node:test';
import assert from 'node:assert/strict';
import {generatePublicId,insertWithPublicIdRetry,PUBLIC_ID_ALPHABET,PUBLIC_ID_LENGTH} from './public-ids.mjs';

test('generated public IDs are 10 Base62 characters',()=>{
  for(let index=0;index<100;index++){
    const id=generatePublicId();
    assert.equal(id.length,PUBLIC_ID_LENGTH);
    assert.match(id,/^[0-9A-Za-z]{10}$/);
    assert.ok([...id].every(character=>PUBLIC_ID_ALPHABET.includes(character)));
  }
});

test('public ID insertion retries the exact uniqueness collision up to the bounded limit',async()=>{
  const tried=[];let generated=0;
  const result=await insertWithPublicIdRetry(async id=>{
    tried.push(id);
    if(tried.length===1)throw Object.assign(new Error('duplicate'),{code:'23505',constraint:'public_posts_short_id_key'});
    return id;
  },'public_posts_short_id_key',()=>['first00000','second0000'][generated++]);
  assert.equal(result,'second0000');
  assert.deepEqual(tried,['first00000','second0000']);
  await assert.rejects(insertWithPublicIdRetry(async()=>{throw Object.assign(new Error('other unique conflict'),{code:'23505',constraint:'other_key'});},'public_posts_short_id_key',()=> 'first00000'));
});
