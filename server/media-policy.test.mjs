import test from 'node:test';
import assert from 'node:assert/strict';
import {publicUploadPause,hasPausedAttachments} from './media-policy.mjs';

test('the media pause stops new and resumed uploads but keeps existing media readable',async()=>{
  for(const path of ['/api/media/uploads','/api/media/uploads/complete','/api/media/uploads/example/resume']){
    const response=publicUploadPause(path,'POST',false);
    assert.equal(response?.status,503);
    assert.equal((await response.json()).code,'media_uploads_paused');
  }
  for(const path of ['/api/media/example','/api/media/example/thumbnail','/api/media/uploads/example'])assert.equal(publicUploadPause(path,'GET'),null);
  assert.equal(publicUploadPause('/api/posts','POST'),null);
  assert.equal(hasPausedAttachments({text:'text-only',attachments:[]}),false);
  assert.equal(hasPausedAttachments({attachments:[{id:'existing-media'}]},false),true);
  assert.equal(hasPausedAttachments({contentBlocks:[{type:'media',position:0}]},false),true);
  assert.equal(hasPausedAttachments({contentBlocks:'invalid'}),false);
});


test('regular media uploads are enabled by default for starting, resuming, and publishing',()=>{
  for(const path of ['/api/media/uploads','/api/media/uploads/complete','/api/media/uploads/example/resume'])assert.equal(publicUploadPause(path,'POST'),null);
  assert.equal(hasPausedAttachments({attachments:[{id:'new-media'}],contentBlocks:[{type:'media',position:0}]}),false);
});
