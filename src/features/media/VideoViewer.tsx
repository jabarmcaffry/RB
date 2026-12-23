import {useEffect,useLayoutEffect,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {ArrowLeft,Heart} from 'lucide-react';
import type {Attachment} from '../../domain/media';
import type {Post} from '../../domain/model';
import {PostMedia,setMediaPreferMuted} from './media';
import './video-viewer.css';

export type VideoViewerItem={key:string;post:Post;attachment:Attachment};

/** Full-screen, vertically snapping video feed. Swipe up/down to move between videos. */
function ViewerInfo({children}:{children:ReactNode}){
  const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const element=ref.current,page=element?.closest<HTMLElement>('.video-viewer-page');
    if(!element||!page)return;
    const apply=()=>page.style.setProperty('--viewer-info-height',`${element.offsetHeight}px`);
    apply();
    const observer=new ResizeObserver(apply);
    observer.observe(element);
    return()=>observer.disconnect();
  },[]);
  return <div ref={ref} className="video-viewer-info">{children}</div>;
}

export function ViewerCaption({text}:{text:string}){
  const [open,setOpen]=useState(false);
  return <button type="button" className={`video-viewer-caption${open?' expanded':''}`} aria-expanded={open} onClick={()=>setOpen(value=>!value)}>{text}</button>;
}

export function VideoViewer({items,startKey,onClose,renderInfo,onNearEnd,onDoubleTapLike}:{items:VideoViewerItem[];startKey:string;onClose:()=>void;renderInfo:(item:VideoViewerItem)=>ReactNode;onNearEnd?:()=>void;onDoubleTapLike?:(item:VideoViewerItem)=>void}){
  const scrollRef=useRef<HTMLDivElement>(null);
  const startIndex=Math.max(0,items.findIndex(item=>item.key===startKey));
  const [index,setIndex]=useState(startIndex);
  const [heart,setHeart]=useState<string|null>(null);
  const nearEndRef=useRef(onNearEnd);nearEndRef.current=onNearEnd;
  useEffect(()=>{if(index>=items.length-3)nearEndRef.current?.();},[index,items.length]);
  useEffect(()=>{if(!heart)return;const timer=window.setTimeout(()=>setHeart(null),750);return()=>window.clearTimeout(timer);},[heart]);
  useLayoutEffect(()=>{const element=scrollRef.current;if(element)element.scrollTop=startIndex*element.clientHeight;},[]);
  useEffect(()=>{
    const previousOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    setMediaPreferMuted(false);
    document.dispatchEvent(new Event('rebur:media-scope-change'));
    scrollRef.current?.focus({preventScroll:true});
    return()=>{
      document.body.style.overflow=previousOverflow;
      setMediaPreferMuted(true);
      window.setTimeout(()=>document.dispatchEvent(new Event('rebur:media-scope-change')),0);
    };
  },[]);
  const onScroll=()=>{
    const element=scrollRef.current;
    if(!element||!element.clientHeight)return;
    const next=Math.round(element.scrollTop/element.clientHeight);
    setIndex(current=>current===next?current:next);
  };
  const onKeyDown=(event:KeyboardEvent<HTMLDivElement>)=>{
    const element=scrollRef.current;
    if(event.key==='Escape'){event.stopPropagation();onClose();return;}
    if(!element)return;
    if(event.key==='ArrowDown'||event.key==='PageDown'){event.preventDefault();element.scrollBy({top:element.clientHeight,behavior:'smooth'});}
    if(event.key==='ArrowUp'||event.key==='PageUp'){event.preventDefault();element.scrollBy({top:-element.clientHeight,behavior:'smooth'});}
  };
  return <div className="video-viewer" role="dialog" aria-modal="true" aria-label="Videos" data-media-scope="viewer">
    <button type="button" className="video-viewer-close" aria-label="Close videos" onClick={onClose}><ArrowLeft size={22}/></button>
    <div ref={scrollRef} className="video-viewer-scroll" tabIndex={-1} onScroll={onScroll} onKeyDown={onKeyDown}>
      {items.map((item,position)=><section key={item.key} className="video-viewer-page" aria-label={`Video ${position+1} of ${items.length}`}>
        <div className="video-viewer-stage" onDoubleClick={()=>{onDoubleTapLike?.(item);setHeart(item.key);}}>{Math.abs(position-index)<=1&&<PostMedia attachment={item.attachment} autoplay immersive/>}{heart===item.key&&<span className="video-viewer-heart" aria-hidden="true"><Heart size={84} fill="currentColor"/></span>}</div>
        <ViewerInfo>{renderInfo(item)}</ViewerInfo>
      </section>)}
    </div>
  </div>;
}
