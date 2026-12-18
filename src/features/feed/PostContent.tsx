import { PreviewText } from '../../shared/ui/PreviewText';
import { MediaSet } from '../media/media';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { previewGroups, PREVIEW_LINES, type PostGroup } from '../../domain/model';
import { searchPreviewGroups, searchPreviewTarget } from '../discovery/search';

export function AutoTextarea({value,onChange,onCaret,placeholder,label,autoFocus,maxLength,rows=1}:{value:string;onChange:(value:string)=>void;onCaret?:(position:number)=>void;placeholder:string;label:string;autoFocus?:boolean;maxLength:number;rows?:number}) {
  const ref=useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(()=>{
    const element=ref.current;
    if(!element)return;
    const resize=()=>{
      element.style.height='auto';
      if(element.scrollHeight){
        const borderHeight=element.offsetHeight-element.clientHeight;
        element.style.height=`${element.scrollHeight+borderHeight}px`;
      }
    };
    resize();
    let width=element.clientWidth;
    const observer=new ResizeObserver(()=>{
      if(element.clientWidth===width)return;
      width=element.clientWidth;
      resize();
    });
    observer.observe(element);
    return()=>observer.disconnect();
  },[value,rows]);
  const caret=()=>onCaret?.(ref.current?.selectionStart??0);
  return <textarea ref={ref} className="create-post-body result-body" autoFocus={autoFocus} aria-label={label} placeholder={placeholder} value={value} rows={rows} maxLength={maxLength} onChange={e=>{onChange(e.target.value);caret();}} onSelect={caret} onFocus={caret}/>;
}
export function ClampedPreviewText({text,maxLines,href,onOpen,className,anchorRef}:{text:string;maxLines:number;href:string;onOpen:()=>void;className:string;anchorRef?:{current:HTMLAnchorElement|null}}){
  return <a ref={anchorRef} className={className} href={href} onClick={event=>{
    if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onOpen();}
  }}><PreviewText text={text} maxLines={maxLines}/></a>;
}
// Feed preview: text is limited to PREVIEW_LINES lines in total, and the preview stops before a second image group.
export function PostPreviewBody({groups,href,onOpen,transform,dataSaver,autoplay,repost,searchQuery}:{groups:PostGroup[];href:string;onOpen:()=>void;transform:(text:string,maxLines:number)=>ReactNode;dataSaver:boolean;autoplay:boolean;repost:boolean;searchQuery?:string}) {
  const shown=searchQuery?searchPreviewGroups(groups,searchQuery):previewGroups(groups);
  const searchTarget=searchQuery?searchPreviewTarget(shown,searchQuery):undefined;
  const firstText=useRef<HTMLAnchorElement>(null);
  const secondText=useRef<HTMLAnchorElement>(null);
  const [used,setUsed]=useState(PREVIEW_LINES);
  const [trimmedSearchLead,setTrimmedSearchLead]=useState('');
  const textCount=shown.filter(group=>group.type==='text').length;
  const key=shown.map(group=>group.type==='text'?group.text:group.attachments.map(item=>item.id).join(',')).join('|');
  const searchKey=`${key}\0${searchQuery||''}`;
  const trimSearchLead=!!searchQuery&&trimmedSearchLead===searchKey;
  useLayoutEffect(()=>{
    const el=firstText.current;
    if(textCount<2||!el)return;
    const measure=()=>{
      const style=getComputedStyle(el),lineHeight=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.8;
      const lines=Math.min(PREVIEW_LINES,Math.max(1,Math.round(el.clientHeight/lineHeight)));
      setUsed(lines);
      if(!searchQuery||!searchTarget)return;
      if(shown.find(group=>group.type==='text')===searchTarget){setTrimmedSearchLead('');return;}
      const currentSearchKey=`${key}\0${searchQuery}`;
      if(PREVIEW_LINES-lines<=0){setTrimmedSearchLead(currentSearchKey);return;}
      const next=secondText.current;
      if(!next)return;
      const bounds=next.getBoundingClientRect();
      const matches=[...next.querySelectorAll('.search-match')];
      const matchedTextVisible=matches.length>0&&matches.every(match=>{
        const rects=[...match.getClientRects()];
        return rects.length>0&&rects.every(rect=>rect.top>=bounds.top-0.5&&rect.bottom<=bounds.bottom+0.5);
      });
      setTrimmedSearchLead(matchedTextVisible?'':currentSearchKey);
    };
    measure();
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
    observer?.observe(el);
    return()=>observer?.disconnect();
  },[key,textCount,used,searchQuery]);
  let textIndex=0;
  return <>{(trimSearchLead?shown.slice(1):shown).map((group,index)=>{
    if(group.type==='media')return <MediaSet key={`media-${index}`} dataSaver={dataSaver} autoplay={autoplay} attachments={group.attachments} preview/>;
    const order=textIndex++;
    const lines=order===0?PREVIEW_LINES:Math.max(0,PREVIEW_LINES-used);
    if(lines===0)return null;
    if(!searchQuery)return <ClampedPreviewText key={`text-${index}`} text={group.text} maxLines={lines} href={href} onOpen={onOpen} className={`${repost?'result-body repost-comment':'result-body'} measured-preview`} anchorRef={order===0?firstText:order===1?secondText:undefined}/>;
    return <a key={`text-${index}`} ref={order===0?firstText:order===1?secondText:undefined} className={`${repost?'result-body repost-comment':'result-body'} measured-preview`} href={href} onClick={e=>{if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();onOpen();}}}>{transform(group.text,lines)}</a>;
  })}</>;
}
