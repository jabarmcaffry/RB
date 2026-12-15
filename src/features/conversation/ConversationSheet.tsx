import {useEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type ReactNode} from 'react';
import {ArrowLeft,X} from 'lucide-react';
import './conversation-sheet.css';

export function ConversationSheet({onClose,onBack,children,footer}:{
  onClose:()=>void;onBack?:()=>void;
  children:ReactNode;footer:ReactNode;
}){
  const [expanded,setExpanded]=useState(false);
  const ref=useRef<HTMLDivElement>(null);
  const dragStart=useRef<number|null>(null),dragged=useRef(false);
  const beginDrag=(event:ReactPointerEvent<HTMLElement>)=>{
    if(!event.currentTarget.classList.contains('conversation-handle')&&event.target instanceof Element&&event.target.closest('button,a,input,textarea,select,summary,details'))return;
    dragStart.current=event.clientY;dragged.current=false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const endDrag=(event:ReactPointerEvent<HTMLElement>)=>{
    if(dragStart.current===null)return;
    const distance=event.clientY-dragStart.current;dragStart.current=null;
    if(Math.abs(distance)<35)return;
    dragged.current=true;
    if(distance<0)setExpanded(true);else if(expanded)setExpanded(false);else onClose();
  };
  const cancelDrag=()=>{dragStart.current=null;};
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
  return <div ref={ref} data-media-scope className={`replies-sheet-layer conversation-layer${expanded?' is-expanded':''}`} role="dialog" aria-modal="true" aria-label="Replies" onKeyDown={event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();return;}
    if(event.key!=='Tab')return;
    const controls=[...event.currentTarget.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),summary,[tabindex="0"]')].filter(element=>element.getClientRects().length>0&&!element.closest('[inert]'));
    const first=controls[0],last=controls.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }}>
    <div className="replies-sheet-backdrop" onClick={onClose}/>
    <section className="replies-sheet conversation-sheet">
      <button type="button" className="conversation-handle" aria-label={expanded?'Collapse conversation':'Expand conversation'} aria-expanded={expanded} onPointerDown={beginDrag} onPointerUp={endDrag} onPointerCancel={cancelDrag} onClick={()=>{if(dragged.current){dragged.current=false;return;}setExpanded(value=>!value);}}><span/></button>
      <header className="conversation-header" onPointerDown={beginDrag} onPointerUp={endDrag} onPointerCancel={cancelDrag}>
        <button type="button" className="icon-button conversation-back" aria-label={onBack?'Back to conversation':'Close conversation'} onClick={onBack||onClose}><ArrowLeft size={22}/></button>
        <h2>Post</h2>
        <div className="conversation-header-actions">
          <button type="button" className="icon-button" aria-label="Close replies" onClick={onClose}><X size={21}/></button>
        </div>
      </header>
      <div className="replies-sheet-body">{children}</div>
      <div className="replies-sheet-footer">{footer}</div>
    </section>
  </div>;
}
