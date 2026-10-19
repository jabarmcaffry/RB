import {useEffect,useRef,useState} from 'react';
import {Pause,Play,Volume2,VolumeX} from 'lucide-react';

export type Attachment={id:string;name:string;kind:'image'|'video'};
type MediaItem={attachment?:Attachment;file?:File};
const VIDEO_FILE_EXTENSIONS=/\.(avi|m4v|mkv|mov|mp4|mpeg|mpg|ogv|webm|wmv)$/i;

export function isVideoFile(file:Pick<File,'name'|'type'>):boolean{
  return file.type.startsWith('video/')||VIDEO_FILE_EXTENSIONS.test(file.name);
}

export function isSupportedMediaFile(file:Pick<File,'name'|'type'>):boolean{
  return file.type.startsWith('image/')||isVideoFile(file);
}

export async function purgeLegacyMedia():Promise<void>{
  if(typeof indexedDB==='undefined')return;
  await new Promise<void>(resolve=>{
    const request=indexedDB.deleteDatabase('rebur.media');
    request.onsuccess=()=>resolve();request.onerror=()=>resolve();request.onblocked=()=>resolve();
  });
}
export async function saveMedia(_file:File):Promise<Attachment>{throw new Error('Media uploads require the server safety and storage workflow.');}
export async function removeMedia(_id?:string):Promise<void>{}
export function PostMedia({attachment,file,blob,ready=true,preview=false,dataSaver=false,autoplay=false}:{dataSaver?:boolean;autoplay?:boolean;attachment?:Attachment;file?:File;blob?:Blob;ready?:boolean;preview?:boolean}){
  const [url,setUrl]=useState(''),[unavailable,setUnavailable]=useState(false),[playing,setPlaying]=useState(false),[muted,setMuted]=useState(true),[currentTime,setCurrentTime]=useState(0),[duration,setDuration]=useState(0);
  const videoRef=useRef<HTMLVideoElement>(null),autoStarted=useRef(false);
  useEffect(()=>{
    let cancelled=false,objectUrl='';
    setUrl('');setUnavailable(false);setPlaying(false);setCurrentTime(0);setDuration(0);
    const load=async()=>{
      try{
        const source=file||blob;
        if(!source&&attachment){if(!ready)return;setUrl(`/api/media/${encodeURIComponent(attachment.id)}`);return;}
        if(!source){setUnavailable(true);return;}
        if(cancelled)return;
        objectUrl=URL.createObjectURL(source);setUrl(objectUrl);
      }catch{if(!cancelled)setUnavailable(true);}
    };
    void load();
    return ()=>{cancelled=true;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[file,blob,ready,attachment?.id]);
  const kind=attachment?.kind||(file&&isVideoFile(file)?'video':'image');
  const shouldAutoplay=autoplay&&!dataSaver;
  useEffect(()=>{if(!shouldAutoplay&&autoStarted.current){videoRef.current?.pause();autoStarted.current=false;}},[shouldAutoplay,url]);
  if(unavailable)return <span className="media-unavailable">Attachment unavailable in this browser.</span>;
  if(!url)return <span className="media-loading" aria-hidden="true"/>;
  const formatTime=(value:number)=>`${Math.floor(value/60)}:${Math.floor(value%60).toString().padStart(2,'0')}`;
  const togglePlayback=()=>{const video=videoRef.current;if(!video)return;if(video.paused)void video.play().catch(()=>setPlaying(false));else video.pause();};
  return <span className={`post-media${kind==='video'?' has-video':''}`}>{kind==='image'?<img src={url} alt={attachment?.name||file?.name||'Attached photo'} loading="eager" decoding="async"/>:<><video ref={videoRef} src={url} autoPlay={shouldAutoplay} muted={muted} onPlay={()=>{setPlaying(true);if(shouldAutoplay)autoStarted.current=true;}} onPause={()=>setPlaying(false)} onTimeUpdate={event=>setCurrentTime(event.currentTarget.currentTime)} onLoadedMetadata={event=>setDuration(Number.isFinite(event.currentTarget.duration)?event.currentTarget.duration:0)} onDurationChange={event=>setDuration(Number.isFinite(event.currentTarget.duration)?event.currentTarget.duration:0)} controls={false} preload={preview||dataSaver?'none':'metadata'} playsInline aria-label={attachment?.name||file?.name||'Attached video'} style={{pointerEvents:'none'}}/>{!playing&&<button type="button" className="video-center-control" aria-label="Play video" onClick={togglePlayback}><Play size={22} fill="currentColor"/></button>}<div className="video-controls" aria-label="Video controls"><button type="button" className="video-control-button" aria-label={playing?'Pause video':'Play video'} onClick={togglePlayback}>{playing?<Pause size={17} fill="currentColor"/>:<Play size={17} fill="currentColor"/>}</button><div className="video-seek" role="slider" tabIndex={duration?0:-1} aria-label="Seek video" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Math.min(currentTime,duration||0)} aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`} aria-disabled={!duration} onPointerDown={event=>{event.currentTarget.setPointerCapture(event.pointerId);const rect=event.currentTarget.getBoundingClientRect(),video=videoRef.current;if(video&&duration){video.currentTime=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))*duration;setCurrentTime(video.currentTime);}}} onPointerMove={event=>{if(!event.currentTarget.hasPointerCapture(event.pointerId))return;const rect=event.currentTarget.getBoundingClientRect(),video=videoRef.current;if(video&&duration){video.currentTime=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))*duration;setCurrentTime(video.currentTime);}}} onKeyDown={event=>{const video=videoRef.current;if(!video||!duration)return;let next=video.currentTime;if(event.key==='ArrowLeft')next-=5;else if(event.key==='ArrowRight')next+=5;else if(event.key==='Home')next=0;else if(event.key==='End')next=duration;else return;event.preventDefault();video.currentTime=Math.max(0,Math.min(duration,next));setCurrentTime(video.currentTime);}}><span className="video-seek-track"><span className="video-seek-progress" style={{width:`${duration?Math.min(100,(currentTime/duration)*100):0}%`}}/><span className="video-seek-thumb" style={{left:`${duration?Math.min(100,(currentTime/duration)*100):0}%`}}/></span></div><span className="video-time" aria-live="off">{formatTime(currentTime)} / {formatTime(duration)}</span><button type="button" className="video-control-button" aria-label={muted?'Unmute video':'Mute video'} aria-pressed={!muted} onClick={()=>{const next=!muted;setMuted(next);if(videoRef.current)videoRef.current.muted=next;}}>{muted?<VolumeX size={17}/>:<Volume2 size={17}/>}</button></div></>}</span>;
}

export function MediaSet({attachments,files,dataSaver=false,autoplay=false,preview=false}:{attachments?:Attachment[];files?:File[];dataSaver?:boolean;autoplay?:boolean;preview?:boolean}){
  const items:MediaItem[]=attachments?.map(attachment=>({attachment}))||files?.map(file=>({file}))||[];
  const [activeIndex,setActiveIndex]=useState(0);
  const trackRef=useRef<HTMLDivElement>(null);
  const pointerStart=useRef<{x:number;y:number}|null>(null);
  const horizontalSwipe=useRef(false);
  const swipeResetTimer=useRef<number|undefined>(undefined);
  const resetSwipe=()=>{if(swipeResetTimer.current!==undefined)window.clearTimeout(swipeResetTimer.current);swipeResetTimer.current=window.setTimeout(()=>{pointerStart.current=null;horizontalSwipe.current=false;swipeResetTimer.current=undefined;},500);};
  useEffect(()=>()=>{if(swipeResetTimer.current!==undefined)window.clearTimeout(swipeResetTimer.current);},[]);
  if(!items.length)return null;
  return <div className={`media-set media-carousel ${preview?'media-carousel-preview':''}`} role="region" aria-label={`${items.length} attached ${items.length===1?'media item':'media items'}. Swipe horizontally to view all.`}>
    <div className="media-carousel-track" ref={trackRef} onPointerDown={event=>{
      if(swipeResetTimer.current!==undefined)window.clearTimeout(swipeResetTimer.current);
      pointerStart.current={x:event.clientX,y:event.clientY};
      horizontalSwipe.current=false;
    }} onPointerMove={event=>{
      const start=pointerStart.current;
      if(start&&Math.abs(event.clientX-start.x)>10&&Math.abs(event.clientX-start.x)>Math.abs(event.clientY-start.y)*1.2)horizontalSwipe.current=true;
    }} onPointerUp={resetSwipe} onPointerCancel={resetSwipe} onClickCapture={event=>{
      if(horizontalSwipe.current)event.stopPropagation();
      pointerStart.current=null;
      horizontalSwipe.current=false;
      if(swipeResetTimer.current!==undefined)window.clearTimeout(swipeResetTimer.current);
      swipeResetTimer.current=undefined;
    }} onScroll={event=>{
      const track=event.currentTarget;
      setActiveIndex(Math.max(0,Math.min(items.length-1,Math.round(track.scrollLeft/Math.max(1,track.clientWidth)))));
    }}>
      {items.map((item,index)=><div className="media-set-item media-carousel-item" key={item.attachment?.id||`${item.file?.name}-${index}`}>
        <div className="media-carousel-frame"><PostMedia dataSaver={dataSaver} autoplay={autoplay} attachment={item.attachment} file={item.file} preview={preview}/></div>
      </div>)}
    </div>
    {items.length>1&&<div className="media-carousel-dots" aria-label={`Media ${activeIndex+1} of ${items.length}`} onPointerDown={event=>{
      event.currentTarget.setPointerCapture(event.pointerId);
      const rect=event.currentTarget.getBoundingClientRect();
      const index=Math.max(0,Math.min(items.length-1,Math.round(((event.clientX-rect.left)/Math.max(1,rect.width))*(items.length-1))));
      trackRef.current?.scrollTo({left:index*trackRef.current.clientWidth,behavior:'auto'});
    }} onPointerMove={event=>{
      if(!event.currentTarget.hasPointerCapture(event.pointerId))return;
      const rect=event.currentTarget.getBoundingClientRect();
      const index=Math.max(0,Math.min(items.length-1,Math.round(((event.clientX-rect.left)/Math.max(1,rect.width))*(items.length-1))));
      trackRef.current?.scrollTo({left:index*trackRef.current.clientWidth,behavior:'auto'});
    }}>
      {items.map((_,index)=><button key={index} type="button" className={`${index===activeIndex?'active ':''}dot-size-${Math.min(index+1,6)}`} aria-label={`Show media ${index+1} of ${items.length}`} aria-current={index===activeIndex?'true':undefined} onClick={()=>trackRef.current?.scrollTo({left:index*trackRef.current.clientWidth,behavior:'smooth'})}/>) }
    </div>}
  </div>;
}
