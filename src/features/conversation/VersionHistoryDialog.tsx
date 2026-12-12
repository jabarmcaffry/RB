import {useEffect,useState} from 'react';
import {Dialog} from '../../shared/ui/Dialog';
import {LinkifiedText} from '../../shared/ui/LinkifiedText';
import './version-history.css';

export type ContentVersion={text:string;savedAt:number|string};
export type HistoryTarget={type:'post'|'reply';id:string};

function dateLabel(value:number|string){
  const date=new Date(value);
  return Number.isNaN(date.getTime())?'Date unavailable':new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(date);
}

export function VersionHistoryDialog({target,currentText,localHistory,local,fetcher,close}:{
  target:HistoryTarget;currentText:string;localHistory?:ContentVersion[];local:boolean;
  fetcher:typeof fetch;close:()=>void;
}){
  const [versions,setVersions]=useState<ContentVersion[]>(()=>localHistory||[]);
  const [loading,setLoading]=useState(!local);
  const [error,setError]=useState('');
  useEffect(()=>{
    if(local){setVersions(localHistory||[]);setLoading(false);return;}
    const controller=new AbortController();setLoading(true);setError('');
    void fetcher(`/api/${target.type==='post'?'posts':'replies'}/${encodeURIComponent(target.id)}/history`,{credentials:'same-origin',signal:controller.signal})
      .then(async response=>{
        const payload=await response.json().catch(()=>({}));
        if(!response.ok)throw new Error(payload.error||'Could not load edit history.');
        if(!Array.isArray(payload.versions))throw new Error('Edit history response was invalid.');
        setVersions(payload.versions.filter((item:any)=>typeof item?.text==='string'&&(typeof item.savedAt==='string'||typeof item.savedAt==='number')));
      })
      .catch(reason=>{if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:'Could not load edit history.');})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[fetcher,local,localHistory,target.id,target.type]);
  const orderedVersions=local?[...versions].reverse():versions;

  return <Dialog title={`${target.type==='post'?'Post':'Reply'} edit history`} close={close}>
    <div className="history-dialog-content">
    <p className="dialog-description">Current text and earlier saved text versions. Changes to attached media are not included.</p>
    <section className="history-version history-current" aria-label="Current version">
      <div className="history-version-heading"><strong>Current version</strong></div>
      <p className="history-version-body">{currentText?<LinkifiedText text={currentText}/>:<span className="history-empty-text">No text in this version.</span>}</p>
    </section>
    <h3 className="history-previous-heading">Earlier versions</h3>
    {loading&&<p className="history-status" role="status">Loading history…</p>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    {!loading&&!error&&!versions.length&&<p className="history-status">No earlier text versions are available.</p>}
    {!loading&&!error&&orderedVersions.map((version,index)=><details className="history-version" key={`${version.savedAt}:${index}`}>
      <summary className="history-version-heading"><strong>Previous version</strong><time>{dateLabel(version.savedAt)}</time></summary>
      <p className="history-version-body">{version.text?<LinkifiedText text={version.text}/>:<span className="history-empty-text">No text in this version.</span>}</p>
    </details>)}
    </div>
  </Dialog>;
}
