import {useEffect,useRef,useState} from 'react';
import {Maximize2,Minimize2,Pause,Play,Repeat,Volume2,VolumeX} from 'lucide-react';
import type Hls from 'hls.js';
import {isLocalMode} from '../../shared/runtime/app-mode';
import {readLocalMedia,removeLocalMedia,saveLocalMedia} from '../../shared/browser/local-media';

export type {Attachment} from '../../domain/media';
import type {Attachment} from '../../domain/media';
type MediaItem={attachment?:Attachment;file?:File};
const VIDEO_FILE_EXTENSIONS=/\.(avi|m4v|mkv|mov|mp4|mpeg|mpg|ogv|webm|wmv)$/i;

type ScrollVideo={
  element:HTMLVideoElement;
  autoplay:boolean;
  visibility:number;
  hideControls:()=>void;
};
const visibleThreshold=0.25;
type VideoQuality='480p'|'720p'|'1080p';
const videoQualities:VideoQuality[]=['480p','720p','1080p'];
const qualityPreferenceKey='rebur.videoQuality';
function readQualityPreference():VideoQuality{
  if(typeof window==='undefined')return '720p';
  try{const saved=window.localStorage.getItem(qualityPreferenceKey);if(videoQualities.includes(saved as VideoQuality))return saved as VideoQuality;}catch{}
  return '720p';
}
function qualityPlaylist(url:string,quality:VideoQuality){return url.replace(/master\.m3u8(?=[?#]|$)/,`${quality}/index.m3u8`);}
const scrollVideos=new Map<Element,ScrollVideo>();
let activeVideo:ScrollVideo|undefined;
let videoObserver:IntersectionObserver|undefined;
let preferMuted=true;
export function setMediaPreferMuted(value:boolean){preferMuted=value;}

function activateVideo(next:ScrollVideo|undefined){
  if(activeVideo===next)return;
  if(activeVideo){
    activeVideo.element.pause();
    activeVideo.hideControls();
  }
  activeVideo=next;
}

function playVideo(player:ScrollVideo,automatic=false){
  const video=player.element;
  video.muted=preferMuted;
  const wantedSound=!video.muted;
  void video.play().catch((error:DOMException)=>{
    if(!automatic||error.name!=='NotAllowedError'||!wantedSound||activeVideo!==player||video.muted)return;
    video.muted=true;
    void video.play().catch(()=>undefined);
  });
}

function updateScrollPlayback(){
  if(document.visibilityState!=='visible'){activateVideo(undefined);return;}
  const scope=document.querySelector('[data-media-scope="viewer"]')||document.querySelector('[data-media-scope]');
  const inScope=(player:ScrollVideo)=>!scope||scope.contains(player.element);
  // Keep the current video on a tie to avoid restarting clips while scrolling.
  let next=activeVideo&&inScope(activeVideo)&&activeVideo.visibility>=visibleThreshold?activeVideo:undefined;
  for(const player of scrollVideos.values()){
    if(inScope(player)&&player.autoplay&&player.visibility>=visibleThreshold&&(!next||player.visibility>next.visibility))next=player;
  }
  if(next===activeVideo)return;
  activateVideo(next);
  if(next){next.hideControls();playVideo(next,true);}
}

function observeVideo(surface:HTMLElement,player:ScrollVideo){
  if(!scrollVideos.size){
    document.addEventListener('visibilitychange',updateScrollPlayback);
    document.addEventListener('rebur:media-scope-change',updateScrollPlayback);
    if(typeof IntersectionObserver!=='undefined'){
      videoObserver=new IntersectionObserver(entries=>{
        for(const entry of entries){
          const player=scrollVideos.get(entry.target);
          if(player)player.visibility=entry.intersectionRatio;
        }
        updateScrollPlayback();
      },{threshold:[0,visibleThreshold,0.5,0.75,1]});
    }
  }
  scrollVideos.set(surface,player);
  if(videoObserver)videoObserver.observe(surface);
  else{player.visibility=1;updateScrollPlayback();}
  return ()=>{
    videoObserver?.unobserve(surface);
    scrollVideos.delete(surface);
    if(activeVideo===player){activateVideo(undefined);queueMicrotask(updateScrollPlayback);}
    if(!scrollVideos.size){
      videoObserver?.disconnect();
      videoObserver=undefined;
      document.removeEventListener('visibilitychange',updateScrollPlayback);
      document.removeEventListener('rebur:media-scope-change',updateScrollPlayback);
    }
  };
}

export function isVideoFile(file:Pick<File,'name'|'type'>):boolean{
  return file.type.startsWith('video/')||VIDEO_FILE_EXTENSIONS.test(file.name);
}

export function isSupportedMediaFile(file:Pick<File,'name'|'type'>):boolean{
  return file.type.startsWith('image/')||isVideoFile(file);
}

export async function saveMedia(file:File):Promise<Attachment>{if(isLocalMode())return saveLocalMedia(file);throw new Error('Media uploads require the server safety and storage workflow.');}
export async function removeMedia(id?:string):Promise<void>{if(isLocalMode()&&id?.startsWith('local-'))await removeLocalMedia(id);}
export function PostMedia({attachment,file,blob,src,ready=true,preview=false,dataSaver=false,autoplay=false,immersive=false}:{dataSaver?:boolean;autoplay?:boolean;immersive?:boolean;attachment?:Attachment;file?:File;blob?:Blob;src?:string;ready?:boolean;preview?:boolean}){
  const [url,setUrl]=useState(''),[unavailable,setUnavailable]=useState(false),[playing,setPlaying]=useState(false),[hasPlayed,setHasPlayed]=useState(false),[muted,setMuted]=useState(true),[loopVideo,setLoopVideo]=useState(true),[controlsVisible,setControlsVisible]=useState(false),[playbackRate,setPlaybackRate]=useState(1),[fullscreen,setFullscreen]=useState(false),[currentTime,setCurrentTime]=useState(0),[duration,setDuration]=useState(0);
  const [preferredQuality,setPreferredQuality]=useState<VideoQuality>(readQualityPreference());
  const preferredQualityRef=useRef(preferredQuality);
  const [availableQualities,setAvailableQualities]=useState<VideoQuality[]>([]);
  const videoRef=useRef<HTMLVideoElement>(null),canvasRef=useRef<HTMLCanvasElement>(null),surfaceRef=useRef<HTMLSpanElement>(null),hideControlsTimer=useRef<number|undefined>(undefined),holdTimer=useRef<number|undefined>(undefined),holdTriggered=useRef(false),hlsRef=useRef<Hls|null>(null),nativeHlsRef=useRef(false);
  useEffect(()=>{
    let cancelled=false,objectUrl='';
    setUrl('');setUnavailable(false);setPlaying(false);setHasPlayed(false);setLoopVideo(true);setControlsVisible(false);setPlaybackRate(1);setFullscreen(false);setCurrentTime(0);setDuration(0);
    const load=async()=>{
      try{
        if(src){if(!cancelled)setUrl(src);return;}
        const local=isLocalMode();
        const source=file||blob||attachment?.previewFile||(local&&attachment?await readLocalMedia(attachment.id):undefined);
        if(!source&&attachment&&!local){if(!ready)return;setUrl(attachment.hls?`/api/media/${encodeURIComponent(attachment.id)}/hls/master.m3u8`:`/api/media/${encodeURIComponent(attachment.id)}`);return;}
        if(!source){setUnavailable(true);return;}
        if(cancelled)return;
        objectUrl=URL.createObjectURL(source);setUrl(objectUrl);
      }catch{if(!cancelled)setUnavailable(true);}
    };
    void load();
    return ()=>{cancelled=true;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[file,blob,src,ready,attachment?.id,attachment?.previewFile,attachment?.hls]);
  const kind=attachment?.kind||(file&&isVideoFile(file)?'video':'image');
  const isHls=kind==='video'&&(attachment?.hls===true||!!src?.includes('/hls/'));
  useEffect(()=>{preferredQualityRef.current=preferredQuality;try{window.localStorage.setItem(qualityPreferenceKey,preferredQuality);}catch{}},[preferredQuality]);
  const shouldAutoplay=autoplay&&!dataSaver;
  useEffect(()=>{
    const video=videoRef.current;
    const surface=surfaceRef.current;
    if(kind!=='video'||!video||!surface||!url)return;
    return observeVideo(surface,{element:video,autoplay:shouldAutoplay,visibility:0,hideControls:()=>setControlsVisible(false)});
  },[shouldAutoplay,kind,url]);
  useEffect(()=>{
    const video=videoRef.current;
    if(kind!=='video'||!video||!url||!isHls)return;
    let cancelled=false,player:Hls|null=null;
    setAvailableQualities(videoQualities);
    const initialize=async()=>{
      try{
        const {default:HlsPlayer}=await import('hls.js');
        if(cancelled)return;
        if(HlsPlayer.isSupported()){
          player=new HlsPlayer({enableWorker:true});hlsRef.current=player;nativeHlsRef.current=false;
          player.on(HlsPlayer.Events.MEDIA_ATTACHED,()=>player?.loadSource(url));
          player.on(HlsPlayer.Events.MANIFEST_PARSED,()=>{
            if(!player)return;
            const available=videoQualities.filter(value=>player!.levels.some(level=>level.height===Number(value.slice(0,-1))));
            setAvailableQualities(available.length?available:videoQualities);
            const selected=player.levels.findIndex(level=>level.height===Number(preferredQualityRef.current.slice(0,-1)));
            player.currentLevel=selected>=0?selected:-1;
          });
          player.on(HlsPlayer.Events.ERROR,(_event,data)=>{if(data.fatal)setUnavailable(true);});
          player.attachMedia(video);
        }else if(video.canPlayType('application/vnd.apple.mpegurl')){
          nativeHlsRef.current=true;video.src=qualityPlaylist(url,preferredQualityRef.current);video.load();
        }else setUnavailable(true);
      }catch{
        if(cancelled)return;
        if(video.canPlayType('application/vnd.apple.mpegurl')){nativeHlsRef.current=true;video.src=qualityPlaylist(url,preferredQualityRef.current);video.load();}
        else setUnavailable(true);
      }
    };
    void initialize();
    return()=>{cancelled=true;player?.destroy();if(hlsRef.current===player)hlsRef.current=null;if(nativeHlsRef.current){nativeHlsRef.current=false;video.removeAttribute('src');video.load();}};
  },[kind,url,isHls]);
  useEffect(()=>{
    if(!isHls||!url)return;
    const player=hlsRef.current;
    if(player){const selected=player.levels.findIndex(level=>level.height===Number(preferredQualityRef.current.slice(0,-1)));if(selected>=0)player.currentLevel=selected;return;}
    if(nativeHlsRef.current&&videoRef.current){const video=videoRef.current,time=video.currentTime,wasPlaying=!video.paused;const restore=()=>{if(Number.isFinite(time))video.currentTime=time;if(wasPlaying)void video.play().catch(()=>undefined);};video.addEventListener('loadedmetadata',restore,{once:true});video.src=qualityPlaylist(url,preferredQualityRef.current);video.load();}
  },[preferredQuality,isHls,url]);
  useEffect(()=>{
    if(hideControlsTimer.current!==undefined)window.clearTimeout(hideControlsTimer.current);
    if(!playing||!controlsVisible)return;
    hideControlsTimer.current=window.setTimeout(()=>setControlsVisible(false),2400);
    return()=>{if(hideControlsTimer.current!==undefined)window.clearTimeout(hideControlsTimer.current);};
  },[playing,controlsVisible]);
  useEffect(()=>()=>{if(hideControlsTimer.current!==undefined)window.clearTimeout(hideControlsTimer.current);if(holdTimer.current!==undefined)window.clearTimeout(holdTimer.current);},[]);
  useEffect(()=>{
    const updateFullscreen=()=>setFullscreen(document.fullscreenElement===surfaceRef.current);
    const onKeyDown=(event:KeyboardEvent)=>{if(event.key==='Escape'&&fullscreen&&document.fullscreenElement!==surfaceRef.current){const surface=surfaceRef.current;if(surface&&typeof surface.hidePopover==='function'){try{surface.hidePopover();}catch{}}setFullscreen(false);}};
    document.addEventListener('fullscreenchange',updateFullscreen);document.addEventListener('keydown',onKeyDown);
    return()=>{document.removeEventListener('fullscreenchange',updateFullscreen);document.removeEventListener('keydown',onKeyDown);};
    },[fullscreen]);
  useEffect(()=>{
    const video=videoRef.current,canvas=canvasRef.current,context=canvas?.getContext('2d');
    if(kind!=='video'||!video||!canvas||!context)return;
    type FrameVideo=HTMLVideoElement&{requestVideoFrameCallback?:(callback:()=>void)=>number;cancelVideoFrameCallback?:(id:number)=>void};
    const frameVideo=video as FrameVideo;
    let stopped=false,animationFrame=0,videoFrame:number|undefined;
    const draw=()=>{
      if(stopped)return;
      if(video.readyState>=HTMLMediaElement.HAVE_CURRENT_DATA&&video.videoWidth&&video.videoHeight){
        if(canvas.width!==video.videoWidth||canvas.height!==video.videoHeight){canvas.width=video.videoWidth;canvas.height=video.videoHeight;if(immersive)canvas.closest('.post-media')?.setAttribute('data-orientation',video.videoHeight>video.videoWidth*1.1?'portrait':'landscape');}
        context.drawImage(video,0,0,canvas.width,canvas.height);
      }
      if(video.paused||video.ended)return;
      if(frameVideo.requestVideoFrameCallback)videoFrame=frameVideo.requestVideoFrameCallback(draw);
      else animationFrame=requestAnimationFrame(draw);
    };
    video.addEventListener('loadeddata',draw);video.addEventListener('play',draw);video.addEventListener('pause',draw);video.addEventListener('seeked',draw);
    draw();
    return()=>{stopped=true;video.removeEventListener('loadeddata',draw);video.removeEventListener('play',draw);video.removeEventListener('pause',draw);video.removeEventListener('seeked',draw);cancelAnimationFrame(animationFrame);if(videoFrame!==undefined)frameVideo.cancelVideoFrameCallback?.(videoFrame);};
  },[url,kind]);
  if(unavailable)return <span className="media-unavailable">Attachment unavailable in this browser.</span>;
  const posterUrl=isLocalMode()||attachment?.previewFile?undefined:attachment?.posterUrl||(kind==='video'&&attachment?.id?`/api/media/${encodeURIComponent(attachment.id)}/thumbnail`:undefined);
  if(!url)return <span className={`post-media${kind==='video'?' has-video':''}`}>{kind==='video'&&posterUrl?<span className="video-poster-frame" aria-hidden="true"><img className="video-poster" src={posterUrl} alt="" decoding="async"/></span>:<span className="media-loading" aria-hidden="true"/>}</span>;
  const formatTime=(value:number)=>`${Math.floor(value/60)}:${Math.floor(value%60).toString().padStart(2,'0')}`;
  const togglePlayback=()=>{
    const surface=surfaceRef.current;
    const player=surface&&scrollVideos.get(surface);
    if(!player)return;
    if(player.element.paused){activateVideo(player);playVideo(player);}
    else player.element.pause();
  };
  const toggleMute=()=>{
    const video=videoRef.current;
    if(!video)return;
    preferMuted=!video.muted;
    video.muted=preferMuted;
    if(activeVideo&&activeVideo.element!==video)activeVideo.element.muted=preferMuted;
    revealControls();
  };
  const revealControls=()=>{setControlsVisible(true);if(hideControlsTimer.current!==undefined)window.clearTimeout(hideControlsTimer.current);if(playing)hideControlsTimer.current=window.setTimeout(()=>setControlsVisible(false),2400);};
  const startHold=()=>{if(holdTimer.current!==undefined)window.clearTimeout(holdTimer.current);holdTriggered.current=false;holdTimer.current=window.setTimeout(()=>{holdTriggered.current=true;revealControls();},420);};
  const endHold=()=>{if(holdTimer.current!==undefined){window.clearTimeout(holdTimer.current);holdTimer.current=undefined;}};
  const handleSurfaceClick=(event:React.MouseEvent)=>{event.preventDefault();event.stopPropagation();if(holdTriggered.current){holdTriggered.current=false;return;}if(immersive){togglePlayback();return;}if(!controlsVisible){revealControls();return;}togglePlayback();revealControls();};
  const toggleFullscreen=async()=>{
    const surface=surfaceRef.current;if(!surface)return;
    if(!immersive&&attachment&&kind==='video'){
      // The app opens the vertical video viewer; fall back to native fullscreen when nothing handles it.
      const request=new CustomEvent('rebur:open-video-viewer',{cancelable:true,detail:{attachmentId:attachment.id}});
      if(!window.dispatchEvent(request))return;
    }
    if(document.fullscreenElement===surface){if(document.exitFullscreen)await document.exitFullscreen().catch(()=>undefined);else setFullscreen(false);return;}
    if(fullscreen){if(typeof surface.hidePopover==='function'){try{surface.hidePopover();}catch{}}setFullscreen(false);return;}
    try{if(surface.requestFullscreen){await surface.requestFullscreen();return;}}catch{}
    if(typeof surface.showPopover==='function'){try{surface.showPopover();setFullscreen(true);return;}catch{}}
    setFullscreen(true);
  };
  const changePlaybackRate=(value:string)=>{const rate=Number(value);setPlaybackRate(rate);if(videoRef.current)videoRef.current.playbackRate=rate;revealControls();};
  return <span ref={kind==='video'?surfaceRef:undefined} popover={kind==='video'?'manual':undefined} className={`post-media${kind==='video'?' has-video':''}${hasPlayed?' has-played':''}${fullscreen?' is-fullscreen':''}${immersive?' is-immersive':''}`} onPointerMove={kind==='video'?revealControls:undefined}>
    {kind==='image'?<img src={url} alt={attachment?.alt||attachment?.name||file?.name||'Attached photo'} loading="eager" decoding="async"/>:<>
        {posterUrl&&<span className="video-poster-frame" aria-hidden="true"><img className="video-poster" src={posterUrl} alt="" decoding="async"/></span>}
        <canvas ref={canvasRef} className="video-frame" role="img" aria-label={attachment?.name||file?.name||'Attached video'}/>
        <video className="video-source" ref={videoRef} src={isHls?undefined:url} loop={loopVideo} muted={muted} playsInline onPlay={()=>{setPlaying(true);setHasPlayed(true);}} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} onVolumeChange={event=>setMuted(event.currentTarget.muted)} onTimeUpdate={event=>setCurrentTime(event.currentTarget.currentTime)} onLoadedMetadata={event=>setDuration(Number.isFinite(event.currentTarget.duration)?event.currentTarget.duration:0)} onDurationChange={event=>setDuration(Number.isFinite(event.currentTarget.duration)?event.currentTarget.duration:0)} controls={false} preload={dataSaver?'none':shouldAutoplay?'auto':preview?'none':'metadata'} disablePictureInPicture disableRemotePlayback controlsList="nodownload noplaybackrate noremoteplayback" aria-hidden="true" tabIndex={-1}/>
        <div className="video-interaction-shield" aria-hidden="true" onClick={handleSurfaceClick} onPointerDown={startHold} onPointerUp={endHold} onPointerCancel={endHold} onPointerLeave={endHold} onContextMenu={event=>{event.preventDefault();event.stopPropagation();}}/>
        <div className={`video-top-controls${controlsVisible?'':' is-hidden'}`} aria-label="Video options" onClick={event=>event.stopPropagation()}>
          <button type="button" className="video-control-button" aria-label={loopVideo?'Turn looping off':'Turn looping on'} aria-pressed={loopVideo} title={loopVideo?'Looping on':'Looping off'} onClick={()=>{setLoopVideo(value=>!value);revealControls();}}><Repeat size={17}/></button>
          {isHls&&<label className="video-speed-control video-quality-control"><span className="sr-only">Video quality</span><select aria-label="Video quality" value={preferredQuality} onChange={event=>setPreferredQuality(event.target.value as VideoQuality)}>{videoQualities.filter(value=>!availableQualities.length||availableQualities.includes(value)).map(value=><option key={value} value={value}>{value}</option>)}</select></label>}
          <label className="video-speed-control"><span className="sr-only">Playback speed</span><select aria-label="Playback speed" value={playbackRate} onChange={event=>changePlaybackRate(event.target.value)}><option value={0.5}>0.5×</option><option value={0.75}>0.75×</option><option value={1}>1×</option><option value={1.25}>1.25×</option><option value={1.5}>1.5×</option><option value={2}>2×</option></select></label>
          <button type="button" className="video-control-button" aria-label={fullscreen?'Exit fullscreen':'Enter fullscreen'} onClick={()=>void toggleFullscreen()}>{fullscreen?<Minimize2 size={17}/>:<Maximize2 size={17}/>}</button>
        </div>
        {!playing&&<button type="button" className="video-center-control" aria-label="Play video" onClick={event=>{event.stopPropagation();togglePlayback();revealControls();}}><Play size={22} fill="currentColor"/></button>}
        <div className={`video-controls${controlsVisible?'':' is-hidden'}`} aria-label="Video controls" onClick={event=>event.stopPropagation()}>
          <button type="button" className="video-control-button" aria-label={playing?'Pause video':'Play video'} onClick={()=>{togglePlayback();revealControls();}}>{playing?<Pause size={17} fill="currentColor"/>:<Play size={17} fill="currentColor"/>}</button>
          <div className="video-seek" role="slider" tabIndex={duration?0:-1} aria-label="Seek video" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Math.min(currentTime,duration||0)} aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`} aria-disabled={!duration} onPointerDown={event=>{event.currentTarget.setPointerCapture(event.pointerId);const rect=event.currentTarget.getBoundingClientRect(),video=videoRef.current;if(video&&duration){video.currentTime=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))*duration;setCurrentTime(video.currentTime);}}} onPointerMove={event=>{if(!event.currentTarget.hasPointerCapture(event.pointerId))return;const rect=event.currentTarget.getBoundingClientRect(),video=videoRef.current;if(video&&duration){video.currentTime=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))*duration;setCurrentTime(video.currentTime);}}} onKeyDown={event=>{const video=videoRef.current;if(!video||!duration)return;let next=video.currentTime;if(event.key==='ArrowLeft')next-=5;else if(event.key==='ArrowRight')next+=5;else if(event.key==='Home')next=0;else if(event.key==='End')next=duration;else return;event.preventDefault();video.currentTime=Math.max(0,Math.min(duration,next));setCurrentTime(video.currentTime);}}><span className="video-seek-track"><span className="video-seek-progress" style={{width:`${duration?Math.min(100,(currentTime/duration)*100):0}%`}}/><span className="video-seek-thumb" style={{left:`${duration?Math.min(100,(currentTime/duration)*100):0}%`}}/></span></div>
          <span className="video-time" aria-live="off">{formatTime(currentTime)} / {formatTime(duration)}</span>
          <button type="button" className="video-control-button" aria-label={muted?'Unmute video':'Mute video'} aria-pressed={!muted} onClick={toggleMute}>{muted?<VolumeX size={17}/>:<Volume2 size={17}/>}</button>
        </div>
    </>}
  </span>;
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
  return <div className={`media-set media-carousel ${preview?'media-carousel-preview':''}${items.length>1?' media-carousel-multi':''}`} role="region" aria-label={`${items.length} attached ${items.length===1?'media item':'media items'}. Swipe horizontally to view all.`}>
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
    {items.length>1&&<div className="media-carousel-indicator" aria-label="Choose media" onPointerDown={event=>{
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
      {items.map((_,index)=><button key={index} type="button" className={`media-carousel-segment${index===activeIndex?' active':''}`} aria-label={`Show media ${index+1} of ${items.length}`} aria-current={index===activeIndex?'true':undefined} onClick={()=>trackRef.current?.scrollTo({left:index*trackRef.current.clientWidth,behavior:'smooth'})}/>) }
    </div>}
  </div>;
}
