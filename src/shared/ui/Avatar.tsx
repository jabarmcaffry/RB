import {useEffect,useState} from 'react';
import type { Person } from '../../domain/model';
import {isLocalMode} from '../runtime/app-mode';
import {readLocalMedia} from '../browser/local-media';

export type AvatarSize = 'small' | 'medium' | 'large';

export function Avatar({person,name,size='medium',previewUrl}:{person?:Person;name?:string;size?:AvatarSize;previewUrl?:string}) {
  const id=person?.avatarId;
  const local=isLocalMode();
  const [photo,setPhoto]=useState<{id:string;url:string}>();
  const [failedUrl,setFailedUrl]=useState<string>();

  useEffect(()=>{
    if(!local||!id?.startsWith('local-')||previewUrl)return;
    let cancelled=false,url:string|undefined;
    void readLocalMedia(id).then(file=>{
      if(cancelled||!file)return;
      url=URL.createObjectURL(file);
      setPhoto({id,url});
    }).catch(()=>{});
    return ()=>{cancelled=true;if(url)URL.revokeObjectURL(url);};
  },[id,local,previewUrl]);

  const src=previewUrl||(id&&(local?(photo?.id===id?photo.url:undefined):`/api/profile-photos/${encodeURIComponent(id)}`));
  const initials=(person?.name||name||'').trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]).join('').toUpperCase()||'?';
  return <span className="avatar" data-avatar-size={size} aria-hidden="true">
    {src&&src!==failedUrl?<img className="avatar-photo" src={src} alt="" onError={()=>setFailedUrl(src)}/>:initials}
  </span>;
}
