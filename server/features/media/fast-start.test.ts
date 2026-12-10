import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,open,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fastStartArgs,fastStartTranscodeArgs,hasFastStart,imageMetadataArgs,stripImageMetadata,isPermanentVideoValidationError,MAX_VIDEO_DURATION_SECONDS,validateVideoDurationMetadata} from './fast-start';

function atom(type:string,size=8){const data=Buffer.alloc(size);data.writeUInt32BE(size,0);data.write(type,4,4,'ascii');return data;}

test('Fast Start command remuxes streams and asks FFmpeg to move MOOV before media data',()=>{
  const args=fastStartArgs('quarantine/input.mov','work/output.mp4');
  assert.ok(args.includes('+faststart'));
  assert.ok(args.includes('-c')&&args[args.indexOf('-c')+1]==='copy');
  assert.ok(args.includes('-f')&&args[args.indexOf('-f')+1]==='mp4');
  assert.ok(!args.includes('|')&&!args.includes('&&'));
  const fallback=fastStartTranscodeArgs('quarantine/input.mov','work/fallback.mp4');
  assert.ok(fallback.includes('+faststart'));
  assert.ok(fallback.includes('libx264')&&fallback.includes('aac'));
  assert.equal(fallback[fallback.indexOf('-threads')+1],'1');
  assert.equal(fallback[fallback.indexOf('-threads:v')+1],'1');
  assert.ok(fallback.includes("scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2"));
});

test('MP4 validation checks atom order and rejects malformed boxes',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'rebur-faststart-'));
  try{
    const front=join(directory,'front.mp4'),back=join(directory,'back.mp4'),broken=join(directory,'broken.mp4');
    await (await open(front,'w')).close();
    await (await open(back,'w')).close();
    await (await open(broken,'w')).close();
    const frontFile=await open(front,'w');await frontFile.writeFile(Buffer.concat([atom('ftyp'),atom('moov'),atom('mdat',16)]));await frontFile.close();
    const backFile=await open(back,'w');await backFile.writeFile(Buffer.concat([atom('ftyp'),atom('mdat',16),atom('moov')]));await backFile.close();
    const brokenFile=await open(broken,'w');await brokenFile.writeFile(Buffer.from([0,0,0,0,109,111,111,118]));await brokenFile.close();
    assert.equal(await hasFastStart(front),true);
    assert.equal(await hasFastStart(back),false);
    assert.equal(await hasFastStart(broken),false);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('videos are limited to 30 minutes and duration must be verifiable',()=>{
  assert.equal(MAX_VIDEO_DURATION_SECONDS,1800);
  assert.equal(validateVideoDurationMetadata(JSON.stringify({format:{duration:'1800'},streams:[{duration:'1800'}]})),1800);
  assert.throws(()=>validateVideoDurationMetadata(JSON.stringify({format:{duration:'1800.01'}})),error=>error.code==='video_too_long');
  assert.throws(()=>validateVideoDurationMetadata(JSON.stringify({format:{duration:'N/A'},streams:[]})),error=>error.code==='video_duration_unavailable');
  assert.throws(()=>validateVideoDurationMetadata('not-json'),error=>error.code==='video_duration_unavailable');
  assert.equal(isPermanentVideoValidationError('video_too_long'),true);
  assert.equal(isPermanentVideoValidationError('video_duration_unavailable'),true);
  assert.equal(isPermanentVideoValidationError('processing_failed'),false);
});

test('image re-encoding disables metadata mapping and selects a codec for each supported upload type',()=>{
  const cases=[['image/jpeg','mjpeg'],['image/png','apng'],['image/webp','libwebp_anim'],['image/avif','libaom-av1']];
  for(const [contentType,encoder] of cases){
    const args=imageMetadataArgs('quarantine/original','work/cleaned',contentType);
    assert.equal(args[args.indexOf('-map_metadata')+1],'-1');
    assert.equal(args[args.indexOf('-map_chapters')+1],'-1');
    assert.equal(args[args.indexOf('-c:v')+1],encoder);
    assert.ok(!args.includes('copy'));
  }
  assert.throws(()=>imageMetadataArgs('input','output','image/gif'),error=>error.code==='unsupported_image_type');
});

test('metadata stripping rejects unapproved formats before launching FFmpeg',async()=>{
  await assert.rejects(stripImageMetadata('input.gif','output.gif','image/gif'),error=>error.code==='unsupported_image_type');
});
