import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowLeft,Maximize2,Minimize2,X} from 'lucide-react';
import './conversation-sheet.css';

export function ConversationSheet({onClose,onBack,media,children,footer}:{
  onClose:()=>void;onBack?:()=>void;media?:ReactNode;
  children:(docked:boolean)=>ReactNode;footer:ReactNode;
}){
  const [expanded,setExpanded]=useState(false);
  const ref=useRef<HTMLDivElement>(null);
  const dragStart=useRef<number|null>(null),dragged=useRef(false);
  const docked=!!media&&!expanded;
  useEffect(()=>{
    const previousFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const previousOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    document.dispatchEvent(new Event('rebur:media-scope-change'));
    ref.current?.querySelector<HTMLButtonElement>('.conversation-back')?.focus({preventScroll:true});
    const containFocus=(event:FocusEvent)=>{
      const target=event.target;
      if(target instanceof Element&&!ref.current?.contains(target)&&!target.closest('dialog[open]'))ref.current?.querySelector<HTMLButtonElement>('.conversation-back')?.focus({preventScroll:true});
    };
    document.addEventListener('focusin',containFocus);
    return()=>{document.removeEventListener('focusin',containFocus);document.body.style.overflow=previousOverflow;if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});queueMicrotask(()=>document.dispatchEvent(new Event('rebur:media-scope-change')));};
  },[]);
  return <div ref={ref} data-media-scope className={`replies-sheet-layer conversation-layer${docked?' has-docked-media':''}${expanded?' is-expanded':''}`} role="dialog" aria-modal="true" aria-label="Replies" onKeyDown={event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();return;}
    if(event.key!=='Tab')return;
    const controls=[...event.currentTarget.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),summary,[tabindex="0"]')].filter(element=>element.getClientRects().length>0&&!element.closest('[inert]'));
    const first=controls[0],last=controls.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }}>
    <div className="replies-sheet-backdrop" onClick={onClose}/>
    {docked&&<div className="conversation-media-stage">{media}</div>}
    <section className="replies-sheet conversation-sheet">
      <button type="button" className="conversation-handle" aria-label={expanded?'Collapse conversation':'Expand conversation'} aria-expanded={expanded} onPointerDown={event=>{dragStart.current=event.clientY;dragged.current=false;event.currentTarget.setPointerCapture(event.pointerId);}} onPointerUp={event=>{
        if(dragStart.current===null)return;
        const distance=event.clientY-dragStart.current;dragStart.current=null;
        if(Math.abs(distance)<35)return;
        dragged.current=true;
        if(distance<0)setExpanded(true);else if(expanded)setExpanded(false);else onClose();
      }} onPointerCancel={()=>{dragStart.current=null;}} onClick={()=>{if(dragged.current){dragged.current=false;return;}setExpanded(value=>!value);}}><span/></button>
      <header className="conversation-header">
        <button type="button" className="icon-button conversation-back" aria-label={onBack?'Back to conversation':'Close conversation'} onClick={onBack||onClose}><ArrowLeft size={22}/></button>
        <h2>Post</h2>
        <div className="conversation-header-actions">
          <button type="button" className="icon-button" aria-label={expanded?'Collapse conversation':'Expand conversation'} aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?<Minimize2 size={17}/>:<Maximize2 size={17}/>}</button>
          <button type="button" className="icon-button" aria-label="Close replies" onClick={onClose}><X size={21}/></button>
        </div>
      </header>
      <div className="replies-sheet-body">{children(docked)}</div>
      <div className="replies-sheet-footer">{footer}</div>
    </section>
  </div>;
}
