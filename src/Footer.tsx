import {useEffect,useRef,useState} from 'react';
import {ChevronDown} from 'lucide-react';
import './footer.css';

export function Footer({local}:{local:boolean}){
  const [open,setOpen]=useState(false);
  const more=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const href=(path:string)=>`${local?'/local':''}${path}`;
  useEffect(()=>{
    if(!open)return;
    const outside=(event:PointerEvent)=>{if(!more.current?.contains(event.target as Node))setOpen(false);};
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setOpen(false);trigger.current?.focus();}};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[open]);
  return <footer className="footer compact-footer">
    <div className="footer-brand"><span>© {new Date().getFullYear()} Rebur</span></div>
    <nav aria-label="Footer">
      <a href={href('/terms')}>Terms</a>
      <a href={href('/privacy')}>Privacy</a>
      {!local&&<a href="https://db-ip.com" rel="noreferrer" title="IP location data by DB-IP" aria-label="IP location data by DB-IP">DB-IP</a>}
      <div className="footer-more" ref={more}>
        <button ref={trigger} className="footer-more-trigger" aria-expanded={open} aria-controls="footer-more-links" onClick={()=>setOpen(value=>!value)}>More<ChevronDown size={12} aria-hidden="true"/></button>
        {open&&<div className="footer-more-panel" id="footer-more-links">
          <a href={href('/help')} onClick={()=>setOpen(false)}>Help center</a>
          <a href={href('/guidelines')} onClick={()=>setOpen(false)}>Community Guidelines</a>
        </div>}
      </div>
    </nav>
  </footer>;
}
