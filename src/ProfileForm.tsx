import {useEffect,useRef,useState} from 'react';
import {ImagePlus} from 'lucide-react';
import {Avatar} from './Avatar';
import {appFetch, isLocalMode, PUBLIC_MEDIA_UPLOADS_ENABLED} from './app-mode';
import {saveLocalMedia} from './local-media';
import type {Person} from './model';
import './profile-form.css';

const types=['image/jpeg','image/png','image/webp'];

async function preparePhoto(file:File) {
  if(!types.includes(file.type)||!file.size||file.size>5*1024*1024)
    throw new Error('Choose a JPG, PNG, or WebP image up to 5 MB.');

  const image=await createImageBitmap(file).catch(()=>{throw new Error('This image could not be opened. Try another photo.');});
  try {
    const canvas=document.createElement('canvas');
    const side=Math.min(image.width,image.height);
    canvas.width=canvas.height=Math.min(side,512);
    const context=canvas.getContext('2d');
    if(!context)throw new Error('Could not prepare the photo.');
    context.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,canvas.width,canvas.height);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/webp',.88));
    if(!blob)throw new Error('Could not prepare the photo.');
    return new File([blob],file.name,{type:blob.type});
  } finally {image.close();}
}

async function uploadPhoto(file:File) {
  if(isLocalMode())return (await saveLocalMedia(file)).id;
  const headers={'content-type':'application/json'};
  const start=await appFetch('/api/media/uploads',{
    method:'POST',headers,body:JSON.stringify({purpose:'profile_photo',contentType:file.type,byteSize:file.size})
  });
  const grant=await start.json();
  if(!start.ok)throw new Error(grant.error||'Could not start the photo upload.');
  const upload=await appFetch(grant.uploadUrl,{method:'PUT',headers:grant.requiredHeaders,body:file});
  if(!upload.ok)throw new Error('Could not upload the photo. Try again.');
  const complete=await appFetch('/api/media/uploads/complete',{
    method:'POST',headers,body:JSON.stringify({uploadId:grant.uploadId})
  });
  const result=await complete.json();
  if(!complete.ok)throw new Error(result.error||'Could not finish the photo upload.');
  return grant.uploadId as string;
}

export function ProfileForm({me,onSave}:{me:Person;onSave:(name:string,bio:string,avatarId?:string|null)=>Promise<void>}) {
  const [name,setName]=useState(me.name),[bio,setBio]=useState(me.bio);
  const [photo,setPhoto]=useState<File|null>(),[preview,setPreview]=useState<string>();
  const [preparing,setPreparing]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');
  const input=useRef<HTMLInputElement>(null);
  const uploaded=useRef<{file:File;id:string}>(null);
  const busy=preparing||saving;
  const canPick=isLocalMode()||PUBLIC_MEDIA_UPLOADS_ENABLED;
  const hasPhoto=photo!==null&&!!(photo||me.avatarId||me.avatarReview);

  useEffect(()=>{
    if(!photo){setPreview(undefined);return;}
    const url=URL.createObjectURL(photo);
    setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[photo]);

  return <form className="stack-form" aria-busy={busy} onSubmit={async event=>{
    event.preventDefault();
    if(!name.trim()||busy)return;
    setSaving(true);
    setError('');
    try {
      if(photo&&uploaded.current?.file!==photo)uploaded.current={file:photo,id:await uploadPhoto(photo)};
      await onSave(name.trim(),bio.trim(),photo?uploaded.current?.id:photo);
    } catch (reason) {
      setError(reason instanceof Error?reason.message:'Could not save your profile.');
    } finally {setSaving(false);}
  }}>
    <div className="profile-photo-editor">
      <Avatar size="large" person={{...me,name,avatarId:photo===null?null:me.avatarId}} previewUrl={photo?preview:undefined}/>
      <div>
        <strong>Profile photo</strong>
        <input ref={input} type="file" accept={types.join(',')} hidden onChange={async event=>{
          const file=event.target.files?.[0];
          event.target.value='';
          if(!file)return;
          setPreparing(true);
          setError('');
          try{setPhoto(await preparePhoto(file));}
          catch(reason){setError(reason instanceof Error?reason.message:'Could not open the photo.');}
          finally{setPreparing(false);}
        }}/>
        <div className="profile-photo-actions">
          {canPick&&<button type="button" className="button secondary small-button" disabled={busy} onClick={()=>input.current?.click()}>
            <ImagePlus size={15}/>{hasPhoto?'Change photo':'Choose photo'}
          </button>}
          {hasPhoto&&<button type="button" className="text-action" disabled={busy} onClick={()=>{setPhoto(null);setError('');}}>Remove photo</button>}
        </div>
        <small>{preparing?'Preparing photo…':photo===undefined&&me.avatarReview==='pending'?'Your new photo is awaiting review.':photo===undefined&&me.avatarReview==='unavailable'?'Your latest photo is unavailable. You can choose another.':'JPG, PNG, or WebP. Up to 5 MB.'}</small>
      </div>
    </div>
    <label>Name<input value={name} disabled={saving} onChange={event=>setName(event.target.value)} maxLength={50} required/></label>
    <label>Bio<textarea value={bio} disabled={saving} onChange={event=>setBio(event.target.value)} maxLength={240} rows={4} placeholder="Write a short bio…"/><small>{bio.length} / 240</small></label>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <button className="button primary" disabled={!name.trim()||busy}>{saving?'Saving…':'Save profile'}</button>
  </form>;
}
