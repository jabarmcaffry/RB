import {useEffect, useRef} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import type {Data} from '../../domain/model';
import {recordEngagement, type Engagement} from './ranking';
export type EntryContext={context:string;position:number};
const INACTIVE_GRACE_MS=60_000;
const VIDEO_END_GRACE_MS=30_000;
export function useEngagement({viewer,context,locationKey,listKey,postId,readingMs,entry,setData}:{viewer:string;context:string|null;locationKey:string;listKey:string;postId:string|null;readingMs:number;entry?:EntryContext;setData:Dispatch<SetStateAction<Data>>}){
  const record=useRef((event:Engagement)=>setData(d=>recordEngagement(d,event)));
  useEffect(()=>{
    if(!context)return;
    const timers=new Map<Element,ReturnType<typeof setTimeout>>();
    const seen=new Set<Element>();
    const visible=new Set<Element>();
    const mark=(element:Element)=>{
      timers.delete(element);
      if(document.visibilityState!=='visible'||!visible.has(element)||seen.has(element))return;
      seen.add(element);
      const id=element.getAttribute('data-post-id');
      if(id)record.current({post:id,viewer,context:element.getAttribute('data-context')||context,kind:'impression',position:Number(element.getAttribute('data-position')),at:Date.now()});
    };
    const schedule=(element:Element)=>{if(!seen.has(element)&&!timers.has(element)&&document.visibilityState==='visible')timers.set(element,setTimeout(()=>mark(element),1000));};
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(entry.isIntersecting&&entry.intersectionRatio>=.5){visible.add(entry.target);schedule(entry.target);}
        else {visible.delete(entry.target);clearTimeout(timers.get(entry.target));timers.delete(entry.target);}
      }
    },{threshold:[0,.5]});
    document.querySelectorAll('[data-post-id]').forEach(element=>observer.observe(element));
    const visibility=()=>{for(const timer of timers.values())clearTimeout(timer);timers.clear();if(document.visibilityState==='visible')visible.forEach(schedule);};
    document.addEventListener('visibilitychange',visibility);
    return()=>{observer.disconnect();timers.forEach(clearTimeout);document.removeEventListener('visibilitychange',visibility);};
  },[viewer,context,locationKey,listKey]);
  useEffect(()=>{
    if(!postId)return;
    const origin=entry||{context:'direct',position:0};
    if(!entry){for(const kind of ['impression','click'] as const)record.current({post:postId,viewer,...origin,kind,at:Date.now()});}
    let elapsed=0,last=performance.now(),lastActivity=last,visible=document.visibilityState==='visible'&&document.hasFocus(),done=false,videoActive=false,videoEndedAt:number|null=null,videoFinished=false;
    const watchedVideos=new Map<HTMLVideoElement,()=>void>(),completedVideos=new WeakSet<HTMLVideoElement>(),previousVideoTimes=new WeakMap<HTMLVideoElement,number>();
    const watchVideo=(video:HTMLVideoElement)=>{
      if(watchedVideos.has(video))return;
      const update=()=>{
        const previous=previousVideoTimes.get(video),current=video.currentTime,duration=video.duration;
        if(video.ended||(video.loop&&Number.isFinite(duration)&&previous!==undefined&&previous>duration-1.5&&current<1.5)){completedVideos.add(video);videoFinished=true;}
        previousVideoTimes.set(video,current);
      };
      const restart=()=>{completedVideos.delete(video);videoFinished=false;previousVideoTimes.set(video,video.currentTime);};
      previousVideoTimes.set(video,video.currentTime);
      video.addEventListener('timeupdate',update);video.addEventListener('ended',update);video.addEventListener('play',restart);
      watchedVideos.set(video,()=>{video.removeEventListener('timeupdate',update);video.removeEventListener('ended',update);video.removeEventListener('play',restart);});
    };
    const playingVideo=()=>{
      const videos=[...document.querySelectorAll<HTMLVideoElement>('.discussion video.video-source')];
      for(const video of videos)watchVideo(video);
      return videos.some(video=>!video.paused&&!video.ended&&!completedVideos.has(video));
    };
    const tick=()=>{
      const now=performance.now();
      const isPlaying=playingVideo();
      if(visible){
        if(isPlaying||videoActive)elapsed+=Math.max(0,now-last);
        else{
          if(videoEndedAt===null){const activeUntil=lastActivity+INACTIVE_GRACE_MS;elapsed+=Math.max(0,Math.min(now,activeUntil)-last);}
          else{const activeUntil=videoEndedAt+VIDEO_END_GRACE_MS;elapsed+=Math.max(0,Math.min(now,activeUntil)-last);}
        }
      }
      if(isPlaying){lastActivity=now;videoEndedAt=null;}
      else if(videoActive){videoEndedAt=videoFinished?now:null;videoFinished=false;}
      videoActive=isPlaying;
      last=now;
      if(elapsed>=readingMs&&!done){done=true;record.current({post:postId,viewer,...origin,kind:'read',at:Date.now()});}
    };
    const activity=()=>{tick();lastActivity=performance.now();videoEndedAt=null;};
    const visibility=()=>{tick();visible=document.visibilityState==='visible'&&document.hasFocus();};
    const focus=()=>{tick();visible=document.visibilityState==='visible'&&document.hasFocus();};
    const blur=()=>{tick();visible=false;};
    const activityEvents:['pointerdown','pointermove','keydown','scroll','wheel','touchstart','input']=['pointerdown','pointermove','keydown','scroll','wheel','touchstart','input'];
    playingVideo();
    const timer=setInterval(tick,1000);
    document.addEventListener('visibilitychange',visibility);
    activityEvents.forEach(event=>document.addEventListener(event,activity,{passive:true}));
    window.addEventListener('focus',focus);window.addEventListener('blur',blur);
    return()=>{tick();clearInterval(timer);document.removeEventListener('visibilitychange',visibility);activityEvents.forEach(event=>document.removeEventListener(event,activity));window.removeEventListener('focus',focus);window.removeEventListener('blur',blur);watchedVideos.forEach(remove=>remove());if(elapsed>=1000)record.current({post:postId,viewer,...origin,kind:'dwell',durationMs:Math.round(elapsed),at:Date.now()});};
  },[postId,viewer,locationKey,readingMs,entry?.context,entry?.position]);
}
