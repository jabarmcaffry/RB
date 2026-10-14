import assert from 'node:assert/strict';
import test from 'node:test';
import {isSupportedMediaFile,isVideoFile} from './media';

test('recognizes video files from their media type or file extension',()=>{
  assert.equal(isVideoFile({name:'clip.mp4',type:''}),true);
  assert.equal(isVideoFile({name:'clip.MOV',type:'application/octet-stream'}),true);
  assert.equal(isVideoFile({name:'clip.bin',type:'video/webm'}),true);
  assert.equal(isVideoFile({name:'photo.jpg',type:'image/jpeg'}),false);
});

test('supports video files with an empty or generic browser media type',()=>{
  assert.equal(isSupportedMediaFile({name:'clip.mp4',type:''}),true);
  assert.equal(isSupportedMediaFile({name:'clip.mov',type:'application/octet-stream'}),true);
  assert.equal(isSupportedMediaFile({name:'photo.jpg',type:'image/jpeg'}),true);
  assert.equal(isSupportedMediaFile({name:'archive.zip',type:'application/zip'}),false);
});
