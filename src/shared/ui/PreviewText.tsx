import {linkedTextParts,shortenLinksInText} from '../text/links';
import '../ui/linkified-text.css';
import {useLayoutEffect,useRef,useState} from 'react';
import {searchExcerpt} from '../text/search-excerpt';
import {fitPreviewText,previewRuns,slicePreviewParts,type PreviewPart} from '../text/preview';
import './preview-text.css';

export function PreviewText({text:fullText,query,maxLines=3,className=''}:{text:string;query?:string;maxLines?:number;className?:string}){
  const text=shortenLinksInText(fullText);
  const ref=useRef<HTMLSpanElement>(null);
  const [parts,setParts]=useState<PreviewPart[]>(()=>[{text,match:false}]);
  useLayoutEffect(()=>{
    const element=ref.current;
    if(!element)return;
    let lastWidth=0,cancelled=false;
    const fit=()=>{
      if(cancelled)return;
      const width=element.getBoundingClientRect().width;
      if(width<=0)return;
      lastWidth=width;
      const style=getComputedStyle(element),probe=document.createElement('div');
      const lineHeight=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.8;
      const lineLimit=Math.max(1,Math.floor(maxLines));
      Object.assign(probe.style,{
        position:'absolute',left:'-100000px',top:'0',visibility:'hidden',width:`${width}px`,
        font:style.font,lineHeight:style.lineHeight,letterSpacing:style.letterSpacing,
        whiteSpace:style.whiteSpace,overflowWrap:style.overflowWrap,wordBreak:style.wordBreak,textWrap:style.textWrap,
      });
      document.body.append(probe);
      const fits=(candidate:PreviewPart[])=>{
        probe.replaceChildren(...previewRuns(candidate).map(run=>{
          const span=document.createElement('span');
          if(run.attached)span.style.whiteSpace='nowrap';
          for(const part of run.parts){
            if(!part.match)span.append(document.createTextNode(part.text));
            else{
              const strong=document.createElement('strong');
              strong.style.fontWeight='600';strong.textContent=part.text;span.append(strong);
            }
          }
          return span;
        }));
        return probe.getBoundingClientRect().height<=lineHeight*lineLimit+0.5&&probe.scrollWidth<=Math.ceil(width)+1;
      };
      try{
        if(!query){
          setParts([{text:fitPreviewText(text,candidate=>fits([{text:candidate,match:false}])),match:false}]);
          return;
        }
        const opening=searchExcerpt(text,query,Number.MAX_SAFE_INTEGER);
        if(fits(opening)){setParts(opening);return;}
        let low=1,high=Math.max(1,text.split(/\s+/u).length),best=searchExcerpt(text,query,1);
        while(low<=high){
          const middle=Math.floor((low+high)/2),candidate=searchExcerpt(text,query,middle);
          if(fits(candidate)){best=candidate;low=middle+1;}
          else high=middle-1;
        }
        if(!fits(best)){
          const content=best.map(part=>part.text).join('');
          const shortened=fitPreviewText(content,candidate=>fits([{text:candidate,match:false}]));
          const prefix=shortened.replace(/…$/u,'');
          best=[...slicePreviewParts(best,0,prefix.length),{text:'…',match:false}];
        }
        setParts(best);
      }finally{probe.remove();}
    };
    fit();
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>{
      if(Math.abs(element.getBoundingClientRect().width-lastWidth)>0.5)fit();
    });
    observer?.observe(element);
    void document.fonts?.ready.then(fit);
    return()=>{cancelled=true;observer?.disconnect();};
  },[text,query,maxLines]);
  return <span ref={ref} className={`preview-text ${className}`.trim()}>{previewRuns(parts).map((run,index)=><span key={index} className={run.attached?'preview-text-attached':undefined}>{run.parts.map((part,partIndex)=>part.match?<strong className="search-match" key={partIndex}>{part.text}</strong>:linkedTextParts(part.text).map((piece,pieceIndex)=>piece.href?<span className="content-link-text" key={pieceIndex}>{piece.text}</span>:piece.text))}</span>)}</span>;
}
