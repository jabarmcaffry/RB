import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HLS_RENDITIONS,createHlsMasterPlaylist,hlsTranscodeArgs} from './hls.ts';
import {join} from 'node:path';

test('HLS transcode arguments produce one bounded H.264/AAC VOD profile per process',()=>{
  assert.deepEqual(HLS_RENDITIONS.map(profile=>profile.quality),['480p','720p','1080p']);
  for(const profile of HLS_RENDITIONS){
    const args=hlsTranscodeArgs('source.mp4','out',profile);
    assert.equal(args.filter((value,index)=>value==='-c:v'&&args[index+1]==='libx264').length,1);
    assert.equal(args.filter((value,index)=>value==='-c:a'&&args[index+1]==='aac').length,1);
    assert.ok(args.includes('0:a:0?'));
    assert.equal(args[args.indexOf('-filter_threads')+1],'1');
    assert.equal(args[args.indexOf('-threads:v')+1],'1');
    assert.equal(args[args.indexOf('-threads:a')+1],'1');
    assert.ok(!args.includes('-filter_complex'));
    assert.ok(args[args.indexOf('-vf')+1].includes(`w=${profile.width}:h=${profile.height}`));
    assert.ok(args.includes(join('out',profile.quality,'index.m3u8')));
    assert.ok(args.includes(join('out',profile.quality,'stream.ts')));
    assert.equal(args[args.indexOf('-b:v')+1],String(profile.bitrate));
    assert.equal(args[args.indexOf('-hls_playlist_type')+1],'vod');
    assert.ok(args.includes('source.mp4'));
    assert.ok(args.includes('single_file+independent_segments'));
  }
});

test('master playlist lists 720p first and advertises only available renditions',()=>{
  const playlist=createHlsMasterPlaylist([
    {quality:'480p',width:854,height:480,audio:true},
    {quality:'720p',width:1280,height:720,audio:true},
    {quality:'1080p',width:1920,height:1080,audio:true},
  ]);
  assert.ok(playlist.startsWith('#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-INDEPENDENT-SEGMENTS\n'));
  assert.ok(playlist.indexOf('720p/index.m3u8')<playlist.indexOf('480p/index.m3u8'));
  assert.ok(playlist.indexOf('480p/index.m3u8')<playlist.indexOf('1080p/index.m3u8'));
  assert.match(playlist,/CODECS="avc1\.64002a,mp4a\.40\.2"/);
  const partial=createHlsMasterPlaylist([{quality:'480p',width:854,height:480,audio:false}]);
  assert.match(partial,/CODECS="avc1\.64002a"/);
  assert.doesNotMatch(partial,/720p|1080p/);
});
