import {useEffect,useRef,useState,type PointerEvent as ReactPointerEvent} from 'react';
import {ArrowDown,ArrowLeft,ArrowRight,ArrowUp,Check,ImagePlus,Minus,Plus,X} from 'lucide-react';
import {Avatar} from './Avatar';
import {appFetch, isLocalMode, PUBLIC_MEDIA_UPLOADS_ENABLED} from './app-mode';
import {saveLocalMedia} from './local-media';
import limits from './content-limits.json';
import type {Person} from './model';
import './profile-form.css';

const types=['image/jpeg','image/png','image/webp'];
const MAX_PHOTO_BYTES=5*1024*1024;
export type ProfileDetails={firstName:string;lastName:string;username:string;bio:string};
type CropPosition={x:number;y:number};
type PhotoDrag={pointerId:number;startX:number;startY:number;startPosition:CropPosition};

async function readPhoto(file:File) {
  if(!types.includes(file.type)||!file.size||file.size>MAX_PHOTO_BYTES)
    throw new Error('Choose a JPG, PNG, or WebP image up to 5 MB.');
  const image=await createImageBitmap(file).catch(()=>{throw new Error('This image could not be opened. Try another photo.');});
  image.close();
  return file;
}

async function preparePhoto(file:File,zoom:number,position:CropPosition) {
  const image=await createImageBitmap(file).catch(()=>{throw new Error('This image could not be opened. Try another photo.');});
  try {
    const canvas=document.createElement('canvas');
    const side=Math.min(image.width,image.height);
    const cropSide=side/zoom;
    const maxX=Math.max(0,(image.width-cropSide)/2);
    const maxY=Math.max(0,(image.height-cropSide)/2);
    const sourceX=Math.max(0,Math.min(image.width-cropSide,(image.width-cropSide)/2-position.x*maxX));
    const sourceY=Math.max(0,Math.min(image.height-cropSide,(image.height-cropSide)/2-position.y*maxY));
    canvas.width=canvas.height=Math.min(512,Math.round(cropSide));
    const context=canvas.getContext('2d');
    if(!context)throw new Error('Could not prepare the photo.');
    context.drawImage(image,sourceX,sourceY,cropSide,cropSide,0,0,canvas.width,canvas.height);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/webp',.88));
    if(!blob)throw new Error('Could not prepare the photo.');
    return new File([blob],'profile-photo.webp',{type:blob.type});
  } finally {image.close();}
}

async function uploadPhoto(file:File,signal?:AbortSignal) {
  if(isLocalMode())return (await saveLocalMedia(file)).id;
  const headers={'content-type':'application/json'};
  const start=await appFetch('/api/media/uploads',{
    method:'POST',headers,signal,body:JSON.stringify({purpose:'profile_photo',contentType:file.type,byteSize:file.size})
  });
  const grant=await start.json().catch(()=>({}));
  if(!start.ok)throw new Error(grant.error||'Could not start the photo upload.');
  if(typeof grant.uploadUrl!=='string'||!grant.uploadUrl)throw new Error('The photo upload did not return a storage URL.');
  let upload:Response;
  try {
    upload=await globalThis.fetch(grant.uploadUrl,{method:'PUT',headers:grant.requiredHeaders,body:file,signal,credentials:'omit',cache:'no-store'});
  } catch {
    throw new Error('The photo could not reach storage. Check your connection and try again.');
  }
  if(!upload.ok)throw new Error(`Could not upload the photo${upload.status?` (${upload.status})`:''}. Try again.`);
  const complete=await appFetch('/api/media/uploads/complete',{
    method:'POST',headers,signal,body:JSON.stringify({uploadId:grant.uploadId})
  });
  const result=await complete.json().catch(()=>({}));
  if(!complete.ok)throw new Error(result.error||'Could not finish the photo upload. Try again.');
  return grant.uploadId as string;
}

export function ProfileForm({me,onSave}:{me:Person;onSave:(details:ProfileDetails,avatarId?:string|null,upload?:(signal?:AbortSignal)=>Promise<string>)=>Promise<void>}) {
  const [givenName,...familyName]=me.name.trim().split(/\s+/);
  const [firstName,setFirstName]=useState(me.firstName??givenName);
  const [lastName,setLastName]=useState(me.lastName??familyName.join(' '));
  const [username,setUsername]=useState(me.username);
  const [bio,setBio]=useState(me.bio);
  const name=[firstName.trim(),lastName.trim()].filter(Boolean).join(' ');
  const [photo,setPhoto]=useState<File|null|undefined>(),[preview,setPreview]=useState<string>();
  const [editingPhoto,setEditingPhoto]=useState<File>();
  const [editPreview,setEditPreview]=useState<string>();
  const [zoom,setZoom]=useState(1),[position,setPosition]=useState<CropPosition>({x:0,y:0});
  const [preparing,setPreparing]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');
  const input=useRef<HTMLInputElement>(null);
  const photoDrag=useRef<PhotoDrag|null>(null);
  const uploaded=useRef<{file:File;id:string}>(null);
  const busy=preparing||saving;
  const canPick=isLocalMode()||PUBLIC_MEDIA_UPLOADS_ENABLED;
  const hasPhoto=photo!==undefined?photo!==null:!!(me.avatarId||me.avatarReview);

  useEffect(()=>{
    if(!photo){setPreview(undefined);return;}
    const url=URL.createObjectURL(photo);
    setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[photo]);
  useEffect(()=>{
    if(!editingPhoto){setEditPreview(undefined);return;}
    const url=URL.createObjectURL(editingPhoto);
    setEditPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[editingPhoto]);

  const move=(axis:'x'|'y',amount:number)=>setPosition(current=>({...current,[axis]:Math.max(-1,Math.min(1,current[axis]+amount))}));
  const beginPhotoDrag=(event:ReactPointerEvent<HTMLDivElement>)=>{
    if(preparing)return;
    event.currentTarget.setPointerCapture(event.pointerId);
    photoDrag.current={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,startPosition:position};
  };
  const dragPhoto=(event:ReactPointerEvent<HTMLDivElement>)=>{
    const drag=photoDrag.current;
    if(!drag||drag.pointerId!==event.pointerId)return;
    const bounds=event.currentTarget.getBoundingClientRect();
    const scale=Math.max(1,zoom)*2;
    setPosition({
      x:Math.max(-1,Math.min(1,drag.startPosition.x+(event.clientX-drag.startX)/(bounds.width||1)*scale)),
      y:Math.max(-1,Math.min(1,drag.startPosition.y+(event.clientY-drag.startY)/(bounds.height||1)*scale)),
    });
  };
  const endPhotoDrag=(event:ReactPointerEvent<HTMLDivElement>)=>{
    if(photoDrag.current?.pointerId===event.pointerId)photoDrag.current=null;
  };
  const cancelPhotoEdit=()=>{setEditingPhoto(undefined);setEditPreview(undefined);setZoom(1);setPosition({x:0,y:0});};

  return <form className="stack-form" aria-busy={busy} onSubmit={async event=>{
    event.preventDefault();
    if(!firstName.trim()||busy)return;
    if(name.length>50){setError('Your full name can be up to 50 characters.');return;}
    setSaving(true);
    setError('');
    try {
      await onSave({firstName:firstName.trim(),lastName:lastName.trim(),username,bio:bio.trim()},photo===null?null:undefined,photo?async signal=>{
        if(uploaded.current?.file!==photo)uploaded.current={file:photo,id:await uploadPhoto(photo,signal)};
        return uploaded.current.id;
      }:undefined);
    } catch (reason) {
      setError(reason instanceof Error?reason.message:'Could not save your profile.');
    } finally {setSaving(false);}
  }}>
    <div className="profile-photo-editor">
      <Avatar size="large" person={{...me,name,avatarId:photo===null?null:me.avatarId}} previewUrl={photo?preview:undefined}/>
      <div className="profile-photo-copy">
        <strong>Profile photo</strong>
        <input ref={input} type="file" accept={types.join(',')} hidden onChange={async event=>{
          const file=event.target.files?.[0];
          event.target.value='';
          if(!file)return;
          setPreparing(true);
          setError('');
          try {setEditingPhoto(await readPhoto(file));setZoom(1);setPosition({x:0,y:0});}
          catch(reason){setError(reason instanceof Error?reason.message:'Could not open the photo.');}
          finally {setPreparing(false);}
        }}/>
        {!editingPhoto&&<div className="profile-photo-actions">
          {canPick&&<button type="button" className="button secondary small-button" disabled={busy} onClick={()=>input.current?.click()}>
            <ImagePlus size={15}/>{hasPhoto?'Change photo':'Choose photo'}
          </button>}
          {hasPhoto&&<button type="button" className="text-action" disabled={busy} onClick={()=>{setPhoto(null);setError('');}}>Remove photo</button>}
        </div>}
        {editingPhoto?<div className="photo-adjuster" aria-label="Adjust profile photo">
          <div className="photo-crop-stage" onPointerDown={beginPhotoDrag} onPointerMove={dragPhoto} onPointerUp={endPhotoDrag} onPointerCancel={endPhotoDrag}>
            <img src={editPreview} alt="Preview of the selected profile photo" draggable="false" style={{transform:`translate(${position.x*10}%,${position.y*10}%) scale(${zoom})`}}/>
            <span className="photo-crop-ring" aria-hidden="true"><span>Profile photo</span></span>
          </div>
          <small className="photo-crop-hint">Drag the photo to position it inside the circle.</small>
          <div className="photo-adjust-controls">
            <button type="button" className="icon-button" aria-label="Zoom out" disabled={zoom<=1} onClick={()=>setZoom(value=>Math.max(1,value-.1))}><Minus size={15}/></button>
            <input aria-label="Zoom" type="range" min="1" max="2.5" step=".05" value={zoom} onChange={event=>setZoom(Number(event.target.value))}/>
            <button type="button" className="icon-button" aria-label="Zoom in" disabled={zoom>=2.5} onClick={()=>setZoom(value=>Math.min(2.5,value+.1))}><Plus size={15}/></button>
          </div>
          <div className="photo-position-controls"><button type="button" className="icon-button" aria-label="Move image up" disabled={zoom<=1} onClick={()=>move('y',-.15)}><ArrowUp size={15}/></button><button type="button" className="icon-button" aria-label="Move image left" disabled={zoom<=1} onClick={()=>move('x',-.15)}><ArrowLeft size={15}/></button><button type="button" className="icon-button" aria-label="Move image right" disabled={zoom<=1} onClick={()=>move('x',.15)}><ArrowRight size={15}/></button><button type="button" className="icon-button" aria-label="Move image down" disabled={zoom<=1} onClick={()=>move('y',.15)}><ArrowDown size={15}/></button></div>
          <div className="profile-photo-actions"><button type="button" className="button primary small-button" onClick={async()=>{setPreparing(true);setError('');try{setPhoto(await preparePhoto(editingPhoto,zoom,position));cancelPhotoEdit();}catch(reason){setError(reason instanceof Error?reason.message:'Could not prepare the photo.');}finally{setPreparing(false);}}} disabled={preparing}><Check size={15}/>Use this photo</button><button type="button" className="text-action" onClick={cancelPhotoEdit} disabled={preparing}><X size={15}/>Cancel</button></div>
        </div>:<small>JPG, PNG, or WebP. Up to 5 MB.</small>}
      </div>
    </div>
    <div className="profile-name-fields">
      <label>First name<input autoComplete="given-name" value={firstName} disabled={saving} onChange={event=>setFirstName(event.target.value)} maxLength={50} required/></label>
      <label>Last name<input autoComplete="family-name" value={lastName} disabled={saving} onChange={event=>setLastName(event.target.value)} maxLength={50}/></label>
    </div>
    <label>Username<span className="username-input"><span aria-hidden="true">@</span><input value={username} disabled={saving} onChange={event=>setUsername(event.target.value.toLowerCase())} autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={20} pattern="[a-z0-9_]{3,20}" title="3–20 letters, numbers, or underscores" required/></span><small>You can change your username once every 14 days.</small></label>
    <label>Bio<textarea value={bio} disabled={saving} onChange={event=>setBio(event.target.value)} maxLength={limits.profileBioCharacters} rows={4} placeholder="Write a short bio…"/><small>{bio.length} / {limits.profileBioCharacters}</small></label>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <button className="button primary" disabled={!firstName.trim()||!username||busy}>{saving?'Saving…':'Save profile'}</button>
  </form>;
}
