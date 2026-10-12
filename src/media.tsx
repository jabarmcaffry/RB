import {useEffect,useState} from 'react';

export type Attachment={id:string;name:string;kind:'image'|'video'};
function database():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('rebur.media',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('files');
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
  return {id,name:file.name,kind:file.type.startsWith('video/')?'video':'image'};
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

async function readMedia(id:string):Promise<Blob|undefined>{
  const db=await database();
  try{return await new Promise((resolve,reject)=>{
    const request=db.transaction('files').objectStore('files').get(id);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });}finally{db.close();}
}

export function PostMedia({attachment,file,preview=false,dataSaver=false}:{dataSaver?:boolean;attachment?:Attachment;file?:File;preview?:boolean}){
  const [url,setUrl]=useState(''),[unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    let cancelled=false,objectUrl='';setUrl('');setUnavailable(false);
    const load=async()=>{
      try{
        const blob=file||(attachment&&await readMedia(attachment.id));
        if(cancelled)return;
        if(!blob){setUnavailable(true);return;}
        objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);
      }catch{if(!cancelled)setUnavailable(true);}
    };
    void load();
    return ()=>{cancelled=true;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[file,attachment?.id]);
  const kind=attachment?.kind||(file?.type.startsWith('video/')?'video':'image');
  if(unavailable)return <span className="media-unavailable">Attachment unavailable in this browser.</span>;
  if(!url)return <span className="media-loading" aria-hidden="true"/>;
  return <span className="post-media">{kind==='image'?<img src={url} alt={attachment?.name||file?.name||'Attached photo'}/>:<video src={url} controls={!preview} preload={dataSaver?'none':'metadata'} playsInline aria-label={attachment?.name||file?.name||'Attached video'}/>}</span>;
}

export function MediaSet({attachments,files,dataSaver=false,preview=false}:{attachments?:Attachment[];files?:File[];dataSaver?:boolean;preview?:boolean}){
  const items=attachments?.map(attachment=>({attachment,file:undefined as File|undefined}))||files?.map(file=>({attachment:undefined as Attachment|undefined,file}))||[];
  if(!items.length)return null;
  const visible=preview?items.slice(0,4):items;
  const remaining=items.length-visible.length;
  return <span className={`media-set media-set-count-${Math.min(visible.length,4)}`}>{visible.map((item,index)=><span className="media-set-item" key={item.attachment?.id||`${item.file?.name}-${index}`}><PostMedia dataSaver={dataSaver} attachment={item.attachment} file={item.file} preview/>{remaining>0&&index===3&&<span className="media-set-more">+{remaining} more</span>}</span>)}</span>;
}
