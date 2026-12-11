import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalPostPath,postSlug,postTextSlug} from './post-url.mjs';

test('post slugs use the opening paragraph, allow normal line breaks, and stop at paragraph boundaries',()=>{
  assert.equal(postTextSlug('Best way to learn Python\nwith steady practice.\n\nA later paragraph is excluded.'),'best-way-to-learn-python-with-steady-practice');
  assert.equal(postTextSlug('Crème brûlée: a quick guide!'),'creme-brulee-a-quick-guide');
  assert.equal(postTextSlug('   \n\n📷 🎥'),'');
});

test('post slugs stop at the last complete word within 60 characters',()=>{
  const text='a'.repeat(56)+' '+'word'+' '+'later';
  assert.equal(postTextSlug(text),'a'.repeat(56));
  assert.equal(postTextSlug('x'.repeat(61)),'');
});

test('post URL uses current author, stable public ID, dynamic slug, and reply short ID',()=>{
  const post={id:'internal-uuid',shortId:'k9Xm2pQ7L4',username:'New_Name',text:'Build a useful website\n\nMore detail'};
  const replies=[{id:'reply-uuid',shortId:'m4R8vT2xQ1'}];
  assert.equal(postSlug(post),'build-a-useful-website');
  assert.equal(canonicalPostPath(post),'/@new_name/p/k9Xm2pQ7L4/build-a-useful-website');
  assert.equal(canonicalPostPath(post,'reply-uuid',replies),'/@new_name/p/k9Xm2pQ7L4/build-a-useful-website?r=m4R8vT2xQ1');
  assert.equal(canonicalPostPath(post,'missing-reply',replies),'/@new_name/p/k9Xm2pQ7L4/build-a-useful-website');
  assert.equal(canonicalPostPath({...post,text:'',blocks:[{type:'media'}]}),'/@new_name/p/k9Xm2pQ7L4');
});
