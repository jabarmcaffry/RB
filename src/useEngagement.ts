import {useEffect, useRef} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import type {Data} from './model';
import {recordEngagement, type Engagement} from './ranking';
export type EntryContext={context:string;position:number};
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
    let elapsed=0,last=performance.now(),visible=document.visibilityState==='visible',done=false;
    const tick=()=>{
      const now=performance.now();
      if(visible)elapsed+=Math.min(2000,now-last);
      last=now;
      if(elapsed>=readingMs&&!done){done=true;record.current({post:postId,viewer,...origin,kind:'read',at:Date.now()});}
    };
    const visibility=()=>{tick();visible=document.visibilityState==='visible';};
    const timer=setInterval(tick,1000);
    document.addEventListener('visibilitychange',visibility);
    return()=>{tick();clearInterval(timer);document.removeEventListener('visibilitychange',visibility);if(elapsed>=1000)record.current({post:postId,viewer,...origin,kind:'dwell',durationMs:Math.min(1_800_000,Math.round(elapsed)),at:Date.now()});};
  },[postId,viewer,locationKey,readingMs,entry?.context,entry?.position]);
}
