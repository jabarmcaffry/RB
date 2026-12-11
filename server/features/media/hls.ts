import {spawn} from 'node:child_process';
import {mkdir,rm,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {MAX_VIDEO_DURATION_SECONDS,validateVideoDurationMetadata} from './fast-start.ts';

export const HLS_RENDITIONS=[
  {quality:'480p',height:480,width:854,bitrate:650_000,maxrate:850_000,bufsize:1_300_000,bandwidth:1_050_000},
  {quality:'720p',height:720,width:1280,bitrate:1_400_000,maxrate:1_850_000,bufsize:2_800_000,bandwidth:2_050_000},
  {quality:'1080p',height:1080,width:1920,bitrate:2_800_000,maxrate:3_650_000,bufsize:5_600_000,bandwidth:4_000_000},
] as const;

export function hlsTranscodeArgs(inputPath:string,outputDirectory:string,rendition:typeof HLS_RENDITIONS[number]):string[]{
  const directory=join(outputDirectory,rendition.quality);
  const scale=`scale=w=${rendition.width}:h=${rendition.height}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
  return ['-nostdin','-hide_banner','-loglevel','error','-y','-filter_threads','1','-threads','1','-i',inputPath,
    '-map','0:v:0','-map','0:a:0?','-sn','-dn','-map_metadata','-1','-map_chapters','-1','-vf',scale,
    '-c:v','libx264','-threads:v','1','-preset','veryfast','-profile:v','high','-level:v','4.2','-pix_fmt','yuv420p',
    '-b:v',String(rendition.bitrate),'-maxrate',String(rendition.maxrate),'-bufsize',String(rendition.bufsize),
    '-force_key_frames','expr:gte(t,n_forced*6)','-sc_threshold','0','-c:a','aac','-threads:a','1','-b:a','96k','-ac','2',
    '-f','hls','-hls_time','6','-hls_playlist_type','vod','-hls_flags','single_file+independent_segments',
    '-hls_segment_filename',join(directory,'stream.ts'),join(directory,'index.m3u8')];
}

export function createHlsMasterPlaylist(renditions:{quality:string;width:number;height:number;audio:boolean}[]):string{
  const byQuality=new Map(renditions.map(item=>[item.quality,item]));
  const ordered=['720p','480p','1080p'];
  const lines=['#EXTM3U','#EXT-X-VERSION:3','#EXT-X-INDEPENDENT-SEGMENTS'];
  for(const quality of ordered){
    const rendition=byQuality.get(quality);
    if(!rendition)continue;
    const bandwidth=HLS_RENDITIONS.find(item=>item.quality===quality)?.bandwidth||1_000_000;
    const codecs=`avc1.64002a${rendition.audio?',mp4a.40.2':''}`;
    lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},AVERAGE-BANDWIDTH=${Math.floor(bandwidth*0.8)},RESOLUTION=${rendition.width}x${rendition.height},CODECS="${codecs}"`,`${quality}/index.m3u8`);
  }
  return `${lines.join('\n')}\n`;
}

export async function processVideoHls(inputPath:string,outputDirectory:string,options:{ffmpegPath?:string;ffprobePath?:string;timeoutMs?:number;onRenditionStart?:(quality:string)=>Promise<void>;onRendition?:(rendition:{quality:string;width:number;height:number;audio:boolean},files:{playlistPath:string;segmentPath:string})=>Promise<void>}={}):Promise<{masterPath:string;duration:number;renditions:{quality:string;width:number;height:number;audio:boolean}[]}>{
  const ffmpeg=options.ffmpegPath||process.env.FFMPEG_PATH||'ffmpeg';
  const ffprobe=options.ffprobePath||process.env.FFPROBE_PATH||'ffprobe';
  const timeoutMs=options.timeoutMs??3*60*60_000;
  const deadline=Date.now()+timeoutMs;
  await mkdir(outputDirectory,{recursive:true});
  const sourceMetadata=await run(ffprobe,['-v','error','-show_entries','format=duration','-show_entries','stream=duration','-of','json',inputPath],30_000);
  const duration=validateVideoDurationMetadata(sourceMetadata);
  const renditions=[];
  for(const rendition of HLS_RENDITIONS){
    const directory=join(outputDirectory,rendition.quality);
    const playlist=join(directory,'index.m3u8');
    const segment=join(directory,'stream.ts');
    await mkdir(directory,{recursive:true});
    const remainingMs=deadline-Date.now();
    if(remainingMs<=0)throw Object.assign(new Error('HLS transcoding timed out'),{code:'ffmpeg_timeout'});
    if(options.onRenditionStart)await options.onRenditionStart(rendition.quality);
    await run(ffmpeg,hlsTranscodeArgs(inputPath,outputDirectory,rendition),remainingMs);
    const [playlistStat,segmentStat]=await Promise.all([stat(playlist),stat(segment)]);
    if(playlistStat.size<1||segmentStat.size<1)throw Object.assign(new Error(`FFmpeg produced an empty ${rendition.quality} HLS rendition`),{code:'hls_output_empty'});
    const metadata=await run(ffprobe,['-v','error','-show_entries','stream=codec_type,codec_name,pix_fmt,width,height','-of','json',playlist],Math.max(1,Math.min(30_000,deadline-Date.now())));
    let parsed:{streams?:{codec_type?:string;codec_name?:string;pix_fmt?:string;width?:number;height?:number}[]};
    try{parsed=JSON.parse(metadata) as typeof parsed;}catch{throw Object.assign(new Error(`ffprobe returned invalid ${rendition.quality} HLS metadata`),{code:'hls_probe_invalid'});}
    const video=parsed.streams?.find(stream=>stream.codec_type==='video');
    const audio=parsed.streams?.filter(stream=>stream.codec_type==='audio')||[];
    if(video?.codec_name!=='h264'||video.pix_fmt!=='yuv420p'||!(Number(video.width)>0)||!(Number(video.height)>0)||Number(video.width)>rendition.width||Number(video.height)>rendition.height||audio.some(stream=>stream.codec_name!=='aac')){
      throw Object.assign(new Error(`${rendition.quality} HLS rendition failed H.264/AAC validation`),{code:'hls_codec_validation_failed'});
    }
    const result={quality:rendition.quality,width:Number(video.width),height:Number(video.height),audio:audio.length>0};
    renditions.push(result);
    if(options.onRendition){
      try{await options.onRendition(result,{playlistPath:playlist,segmentPath:segment});}
      finally{await rm(directory,{recursive:true,force:true});}
    }
  }
  const masterPath=join(outputDirectory,'master.m3u8');
  await writeFile(masterPath,createHlsMasterPlaylist(renditions),'utf8');
  return {masterPath,duration,renditions};
}

async function run(binary:string,args:string[],timeoutMs:number):Promise<string>{
  return new Promise((resolve,reject)=>{
    const child=spawn(binary,args,{stdio:['ignore','pipe','pipe'],windowsHide:true});
    let stdout='',stderr='',settled=false;
    const tool=binary.toLowerCase().includes('ffprobe')?'ffprobe':'ffmpeg';
    const timer=setTimeout(()=>{child.kill('SIGKILL');finish(Object.assign(new Error(`${binary} timed out`),{code:`${tool}_timeout`}));},timeoutMs);
    const finish=(error?:Error)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(stdout);};
    child.stdout.setEncoding('utf8').on('data',chunk=>{stdout=(stdout+chunk).slice(-16_000);});
    child.stderr.setEncoding('utf8').on('data',chunk=>{stderr=(stderr+chunk).slice(-8_000);});
    child.once('error',error=>finish(error));
    child.once('close',code=>code===0?finish():finish(Object.assign(new Error(`${binary} exited with code ${code}: ${stderr.trim()||'no diagnostic output'}`),{code:`${tool}_failed`})));
  });
}
