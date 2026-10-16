import {useEffect,useRef,useState} from 'react';

export type Attachment={id:string;name:string;kind:'image'|'video'};
type MediaItem={attachment?:Attachment;file?:File};
const VIDEO_FILE_EXTENSIONS=/\.(avi|m4v|mkv|mov|mp4|mpeg|mpg|ogv|webm|wmv)$/i;

export function isVideoFile(file:Pick<File,'name'|'type'>):boolean{
  return file.type.startsWith('video/')||VIDEO_FILE_EXTENSIONS.test(file.name);
}

export function isSupportedMediaFile(file:Pick<File,'name'|'type'>):boolean{
  return file.type.startsWith('image/')||isVideoFile(file);
}

function database():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('rebur.media',1);
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('files'))request.result.createObjectStore('files');};
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

export async function saveMedia(file:File):Promise<Attachment>{
  const db=await database(),id=crypto.randomUUID();
  try{await new Promise<void>((resolve,reject)=>{
    const transaction=db.transaction('files','readwrite');
    transaction.objectStore('files').put(file,id);
    transaction.oncomplete=()=>resolve();
    transaction.onerror=()=>reject(transaction.error);
    transaction.onabort=()=>reject(transaction.error);
  });}finally{db.close();}
  return {id,name:file.name,kind:isVideoFile(file)?'video':'image'};
}

export async function removeMedia(id?:string):Promise<void>{
  const db=await database();
  try{await new Promise<void>((resolve,reject)=>{
    const transaction=db.transaction('files','readwrite'),store=transaction.objectStore('files');
    if(id)store.delete(id);else store.clear();
    transaction.oncomplete=()=>resolve();
    transaction.onerror=()=>reject(transaction.error);
    transaction.onabort=()=>reject(transaction.error);
  });}finally{db.close();}
}

async function readMediaMany(ids:string[]):Promise<Record<string,Blob|undefined>>{
  if(!ids.length)return {};
  const db=await database();
  try{
    const store=db.transaction('files','readonly').objectStore('files');
    const entries=await Promise.all(ids.map(id=>new Promise<[string,Blob|undefined]>((resolve,reject)=>{
      const request=store.get(id);
      request.onsuccess=()=>resolve([id,request.result as Blob|undefined]);
      request.onerror=()=>reject(request.error);
    })));
    return Object.fromEntries(entries);
  }finally{db.close();}
}

export function PostMedia({attachment,file,blob,ready=true,preview=false,dataSaver=false,autoplay=false}:{dataSaver?:boolean;autoplay?:boolean;attachment?:Attachment;file?:File;blob?:Blob;ready?:boolean;preview?:boolean}){
  const [url,setUrl]=useState(''),[unavailable,setUnavailable]=useState(false);
  const videoRef=useRef<HTMLVideoElement>(null),autoStarted=useRef(false);
  useEffect(()=>{
    let cancelled=false,objectUrl='';
    setUrl('');setUnavailable(false);
    const load=async()=>{
      try{
        const source=file||blob;
        if(!source){if(attachment&&!ready)return;if(!attachment||ready)setUnavailable(true);return;}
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
  return <span className="post-media">{kind==='image'?<img src={url} alt={attachment?.name||file?.name||'Attached photo'} loading="eager" decoding="async"/>:<video ref={videoRef} src={url} autoPlay={shouldAutoplay} muted={shouldAutoplay} onPlay={()=>{if(shouldAutoplay)autoStarted.current=true;}} controls={!preview} preload={dataSaver?'none':'metadata'} playsInline aria-label={attachment?.name||file?.name||'Attached video'}/>}</span>;
}

export function MediaSet({attachments,files,dataSaver=false,autoplay=false,preview=false}:{attachments?:Attachment[];files?:File[];dataSaver?:boolean;autoplay?:boolean;preview?:boolean}){
  const items:MediaItem[]=attachments?.map(attachment=>({attachment}))||files?.map(file=>({file}))||[];
  const attachmentKey=attachments?.map(item=>item.id).join(',')||'';
  const [blobs,setBlobs]=useState<Record<string,Blob|undefined>>({});
  const [mediaReady,setMediaReady]=useState(!attachments?.length);
  const [activeIndex,setActiveIndex]=useState(0);
  const trackRef=useRef<HTMLDivElement>(null);
  const pointerStart=useRef<{x:number;y:number}|null>(null);
  const horizontalSwipe=useRef(false);
  const swipeResetTimer=useRef<number|undefined>(undefined);
  const resetSwipe=()=>{if(swipeResetTimer.current!==undefined)window.clearTimeout(swipeResetTimer.current);swipeResetTimer.current=window.setTimeout(()=>{pointerStart.current=null;horizontalSwipe.current=false;swipeResetTimer.current=undefined;},500);};
  useEffect(()=>{
    let cancelled=false;
    const ids=attachments?.map(item=>item.id)||[];
    if(!ids.length){setBlobs({});setMediaReady(true);return;}
    setMediaReady(false);
    void readMediaMany(ids).then(next=>{if(!cancelled){setBlobs(next);setMediaReady(true);}}).catch(()=>{if(!cancelled){setBlobs({});setMediaReady(true);}});
    return ()=>{cancelled=true;};
  },[attachmentKey]);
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
        <div className="media-carousel-frame"><PostMedia dataSaver={dataSaver} autoplay={autoplay} attachment={item.attachment} file={item.file} blob={item.attachment?blobs[item.attachment.id]:undefined} ready={!item.attachment||mediaReady} preview/></div>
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
