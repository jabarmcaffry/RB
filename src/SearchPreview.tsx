import {useLayoutEffect,useRef,useState} from 'react';
import {PREVIEW_LINES} from './model';
import {searchExcerpt,type SearchExcerptPart} from './search';

export function SearchPreview({text,query,maxLines=PREVIEW_LINES}:{text:string;query:string;maxLines?:number}){
  const ref=useRef<HTMLSpanElement>(null);
  const [parts,setParts]=useState(()=>searchExcerpt(text,query));
  useLayoutEffect(()=>{
    const element=ref.current,parent=element?.parentElement;
    if(!parent)return;
    const lineLimit=Math.min(PREVIEW_LINES,Math.max(1,Math.floor(maxLines)));
    let previousWidth=0;
    const fit=()=>{
      const width=parent.getBoundingClientRect().width;
      if(width<=0)return;
      previousWidth=width;
      const style=getComputedStyle(parent),probe=document.createElement('div');
      Object.assign(probe.style,{position:'absolute',left:'-100000px',top:'0',visibility:'hidden',width:`${width}px`,font:style.font,lineHeight:style.lineHeight,letterSpacing:style.letterSpacing,overflowWrap:'anywhere',whiteSpace:'pre-wrap'});
      document.body.append(probe);
      const lineHeight=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.8;
      const measure=(candidate:SearchExcerptPart[])=>{
        probe.replaceChildren(...candidate.map(part=>{
          if(!part.match)return document.createTextNode(part.text);
          const strong=document.createElement('strong');strong.style.fontWeight='600';strong.textContent=part.text;return strong;
        }));
        return probe.getBoundingClientRect().height<=lineHeight*lineLimit+0.5;
      };
      try{
        // Preserve the original opening when a whole matching word fits; only
        // seek a passage otherwise.
        const opening=searchExcerpt(text,query,Number.MAX_SAFE_INTEGER);
        measure(opening);
        const bottom=probe.getBoundingClientRect().top+lineHeight*lineLimit+0.5;
        const openingMatches=[...probe.querySelectorAll('strong')];
        if(probe.getBoundingClientRect().height<=lineHeight*lineLimit+0.5&&openingMatches.some(match=>[...match.getClientRects()].every(rect=>rect.bottom<=bottom))){
          setParts(opening);return;
        }
        let low=1,high=256,best=searchExcerpt(text,query,1);
        while(low<=high){
          const middle=Math.floor((low+high)/2),candidate=searchExcerpt(text,query,middle);
          if(measure(candidate)){best=candidate;low=middle+1;}else high=middle-1;
        }
        setParts(best);
      }finally{probe.remove();}
    };
    fit();
    const observer=new ResizeObserver(()=>{if(Math.abs(parent.getBoundingClientRect().width-previousWidth)>0.5)fit();});
    observer.observe(parent);
    return ()=>observer.disconnect();
  },[text,query,maxLines]);
  return <span ref={ref}>{parts.map((part,index)=>part.match?<strong className="search-match" key={index}>{part.text}</strong>:part.text)}</span>;
}
