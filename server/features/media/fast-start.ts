import {open,rename,rm,stat} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import limits from '../../../src/shared/runtime/content-limits.json' with {type:'json'};

export const MAX_VIDEO_DURATION_SECONDS=limits.publicPostVideoMaxDurationSeconds;
export function isPermanentVideoValidationError(code:unknown):boolean{
  return code==='video_too_long'||code==='video_duration_unavailable';
}

export function validateVideoDurationMetadata(metadata:string):number{
  let parsed:{format?:{duration?:string};streams?:{duration?:string}[]};
  try{parsed=JSON.parse(metadata) as typeof parsed;}catch{throw Object.assign(new Error('ffprobe returned invalid video duration data'),{code:'video_duration_unavailable'});}
  const durations=[parsed.format?.duration,...(parsed.streams||[]).map(stream=>stream.duration)]
    .map(value=>Number(value)).filter(value=>Number.isFinite(value)&&value>0);
  if(!durations.length)throw Object.assign(new Error('Video duration could not be verified'),{code:'video_duration_unavailable'});
  const duration=Math.max(...durations);
  if(duration>MAX_VIDEO_DURATION_SECONDS)throw Object.assign(new Error('Video exceeds the 30-minute maximum duration'),{code:'video_too_long'});
  return duration;
}

export function fastStartArgs(inputPath:string,outputPath:string):string[]{
  return ['-nostdin','-hide_banner','-loglevel','error','-y','-i',inputPath,'-map','0','-c','copy','-movflags','+faststart','-f','mp4',outputPath];
}
export function fastStartTranscodeArgs(inputPath:string,outputPath:string):string[]{
  return ['-nostdin','-hide_banner','-loglevel','error','-y','-filter_threads','1','-threads','1','-i',inputPath,'-map','0:v:0','-map','0:a?','-sn','-dn','-vf',"scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",'-c:v','libx264','-threads:v','1','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart','-f','mp4',outputPath];
}

const imageFormats:Record<string,{encoder:string;format:string;options:string[]}>= {
  'image/jpeg':{encoder:'mjpeg',format:'image2',options:['-q:v','2']},
  'image/png':{encoder:'apng',format:'apng',options:['-plays','0']},
  'image/webp':{encoder:'libwebp_anim',format:'webp',options:['-lossless','1','-quality','100','-loop','0']},
  'image/avif':{encoder:'libaom-av1',format:'avif',options:['-crf','0','-b:v','0']},
};

export function imageMetadataArgs(inputPath:string,outputPath:string,contentType:string):string[]{
  const image=imageFormats[contentType];
  if(!image)throw Object.assign(new Error('Unsupported image type for metadata stripping'),{code:'unsupported_image_type'});
  return ['-nostdin','-hide_banner','-loglevel','error','-y','-i',inputPath,'-map','0:v:0','-map_metadata','-1','-map_chapters','-1','-fps_mode','passthrough','-c:v',image.encoder,...image.options,'-f',image.format,outputPath];
}

export async function stripImageMetadata(inputPath:string,outputPath:string,contentType:string,options:{ffmpegPath?:string;ffprobePath?:string;timeoutMs?:number}={}):Promise<{path:string;bytes:number;metadataStripped:true}>{
  const ffmpeg=options.ffmpegPath||process.env.FFMPEG_PATH||'ffmpeg';
  const ffprobe=options.ffprobePath||process.env.FFPROBE_PATH||'ffprobe';
  const timeoutMs=options.timeoutMs||5*60_000;
  const temporary=`${outputPath}.${randomUUID()}.partial`;
  try{
    await run(ffmpeg,imageMetadataArgs(inputPath,temporary,contentType),timeoutMs);
    const output=await stat(temporary);
    if(output.size<1)throw new Error('Metadata-stripped image is empty');
    const metadata=await run(ffprobe,['-v','error','-show_entries','format=format_name:stream=codec_type,width,height','-of','json',temporary],30_000);
    let parsed:{format?:{format_name?:string};streams?:{codec_type?:string;width?:number;height?:number}[]};
    try{parsed=JSON.parse(metadata) as typeof parsed;}catch{throw new Error('ffprobe returned invalid image metadata');}
    const stream=parsed.streams?.find(item=>item.codec_type==='video');
    if(!stream||!(Number(stream.width)>0)||!(Number(stream.height)>0)||!parsed.format?.format_name)throw new Error('Processed output is not a valid image');
    await rename(temporary,outputPath);
    const final=await stat(outputPath);
    return {path:outputPath,bytes:final.size,metadataStripped:true};
  }finally{
    await rm(temporary,{force:true}).catch(()=>undefined);
  }
}

function run(binary:string,args:string[],timeoutMs:number):Promise<string>{
  return new Promise((resolve,reject)=>{
    const child=spawn(binary,args,{stdio:['ignore','pipe','pipe'],windowsHide:true});
    let stdout='',stderr='',settled=false;
    const timer=setTimeout(()=>{child.kill('SIGKILL');finish(new Error(`${binary} timed out`));},timeoutMs);
    const finish=(error?:Error)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(stdout);};
    child.stdout.setEncoding('utf8').on('data',chunk=>{stdout=(stdout+chunk).slice(-16_000);});
    child.stderr.setEncoding('utf8').on('data',chunk=>{stderr=(stderr+chunk).slice(-8_000);});
    child.once('error',error=>finish(error));
    child.once('close',code=>code===0?finish():finish(new Error(`${binary} exited with code ${code}: ${stderr.trim()||'no diagnostic output'}`)));
  });
}

export async function hasFastStart(path:string):Promise<boolean>{
  const file=await open(path,'r');
  try{
    const length=(await file.stat()).size;
    let offset=0,moov=-1,mdat=-1;
    while(offset+8<=length){
      const header=Buffer.alloc(16);
      const {bytesRead}=await file.read(header,0,16,offset);
      if(bytesRead<8)return false;
      let size=header.readUInt32BE(0),headerSize=8;
      const type=header.toString('ascii',4,8);
      if(size===1){if(bytesRead<16)return false;const large=header.readBigUInt64BE(8);if(large>BigInt(Number.MAX_SAFE_INTEGER))return false;size=Number(large);headerSize=16;}
      else if(size===0)size=length-offset;
      if(size<headerSize||offset+size>length)return false;
      if(type==='moov'&&moov<0)moov=offset;
      if(type==='mdat'&&mdat<0)mdat=offset;
      if(moov>=0&&mdat>=0)return moov<mdat;
      offset+=size;
    }
    return moov>=0&&mdat>=0&&moov<mdat;
  }finally{await file.close();}
}

async function assertValidMp4(path:string,ffprobePath:string):Promise<boolean>{
  const metadata=await run(ffprobePath,['-v','error','-show_entries','format=format_name,duration','-show_entries','stream=codec_type,codec_name,pix_fmt,width,height,duration','-of','json',path],30_000);
  let parsed:{format?:{format_name?:string;duration?:string};streams?:{codec_type?:string;codec_name?:string;pix_fmt?:string;width?:number;height?:number;duration?:string}[]};
  try{parsed=JSON.parse(metadata) as typeof parsed;}catch{throw new Error('ffprobe returned invalid metadata');}
  validateVideoDurationMetadata(metadata);
  const video=parsed.streams?.find(stream=>stream.codec_type==='video');
  if(!parsed.format?.format_name?.split(',').some(format=>format==='mp4'||format==='mov')||!video){
    throw new Error('Processed output is not a playable MP4 video');
  }
  if(!(await hasFastStart(path)))throw new Error('Processed MP4 did not place the MOOV atom before media data');
  const audio=parsed.streams?.filter(stream=>stream.codec_type==='audio')||[];
  return video.codec_name==='h264'&&video.pix_fmt==='yuv420p'&&Number(video.width)>0&&Number(video.height)>0&&Math.max(video.width!,video.height!)<=1280&&audio.every(stream=>stream.codec_name==='aac');
}

export async function processVideoFastStart(inputPath:string,outputPath:string,options:{ffmpegPath?:string;ffprobePath?:string;timeoutMs?:number}={}):Promise<{path:string;bytes:number;fastStart:true}>{
  const ffmpeg=options.ffmpegPath||process.env.FFMPEG_PATH||'ffmpeg';
  const ffprobe=options.ffprobePath||process.env.FFPROBE_PATH||'ffprobe';
  const timeoutMs=options.timeoutMs||60*60_000;
  const temporary=`${outputPath}.${randomUUID()}.partial.mp4`;
  try{
    const sourceMetadata=await run(ffprobe,['-v','error','-show_entries','format=duration','-show_entries','stream=duration','-of','json',inputPath],30_000);
    validateVideoDurationMetadata(sourceMetadata);
    let remuxError:unknown;
    try{
      await run(ffmpeg,fastStartArgs(inputPath,temporary),timeoutMs);
      if(!(await assertValidMp4(temporary,ffprobe)))throw new Error('Video codec is not broadly supported; converting to H.264/AAC');
    }catch(error){remuxError=error;await rm(temporary,{force:true});
      if(isPermanentVideoValidationError((error as NodeJS.ErrnoException)?.code))throw error;
      try{
        await run(ffmpeg,fastStartTranscodeArgs(inputPath,temporary),timeoutMs);
        if(!(await assertValidMp4(temporary,ffprobe)))throw new Error('Transcoded video did not meet H.264/AAC playback requirements');
      }catch(transcodeError){
        if(isPermanentVideoValidationError((transcodeError as NodeJS.ErrnoException)?.code))throw transcodeError;
        throw new Error(`Video remux and fallback transcode both failed. Remux: ${remuxError instanceof Error?remuxError.message:String(remuxError)}; transcode: ${transcodeError instanceof Error?transcodeError.message:String(transcodeError)}`);
      }
    }
    await rename(temporary,outputPath);
    const output=await stat(outputPath);
    return {path:outputPath,bytes:output.size,fastStart:true};
  }finally{
    await rm(temporary,{force:true}).catch(()=>undefined);
  }
}

export async function extractVideoPoster(inputPath:string,outputPath:string,options:{ffmpegPath?:string;timeoutMs?:number}={}):Promise<{path:string;bytes:number}>{
  const ffmpeg=options.ffmpegPath||process.env.FFMPEG_PATH||'ffmpeg';
  const timeoutMs=options.timeoutMs||60_000;
  await run(ffmpeg,['-nostdin','-hide_banner','-loglevel','error','-y','-filter_threads','1','-threads','1','-i',inputPath,'-map','0:v:0','-frames:v','1','-vf',"scale='min(640,iw)':'min(480,ih)':force_original_aspect_ratio=decrease",'-threads:v','1','-q:v','4','-f','image2',outputPath],timeoutMs);
  const output=await stat(outputPath);
  if(output.size<1)throw new Error('Video poster extraction produced an empty image');
  return {path:outputPath,bytes:output.size};
}
