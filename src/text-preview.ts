export type PreviewPart={text:string;match:boolean};

export function appendEllipsis(text:string):string{
  return text.replace(/[.\u2026\s]+$/u,'')+'…';
}

export function slicePreviewParts(parts:PreviewPart[],start:number,end:number):PreviewPart[]{
  let offset=0;
  return parts.flatMap(part=>{
    const from=Math.max(0,start-offset),to=Math.min(part.text.length,end-offset);
    offset+=part.text.length;
    return to>from?[{...part,text:part.text.slice(from,to)}]:[];
  });
}

export function previewRuns(parts:PreviewPart[]){
  const text=parts.map(part=>part.text).join('');
  const head=(text.startsWith('…')||text.startsWith('...'))?(text.search(/\s/u)<0?text.length:text.search(/\s/u)):0;
  const tail=(text.endsWith('…')||text.endsWith('...'))?text.search(/\S+$/u):text.length;
  const boundaries=[0,head,Math.max(head,tail),text.length];
  return boundaries.slice(1).flatMap((end,index)=>{
    const start=boundaries[index];
    return end>start?[{parts:slicePreviewParts(parts,start,end),attached:start<head||end>tail}]:[];
  });
}

export function fitPreviewText(text:string,fits:(candidate:string)=>boolean):string{
  if(fits(text))return text;
  const endings=[...text.matchAll(/\S+/gu)].map(match=>match.index+match[0].length);
  let low=0,high=endings.length-1,best='';
  while(low<=high){
    const middle=Math.floor((low+high)/2);
    const candidate=appendEllipsis(text.slice(0,endings[middle]));
    if(fits(candidate)){best=candidate;low=middle+1;}
    else high=middle-1;
  }
  if(best)return best;
  const firstWord=text.trimStart().match(/^\S+/u)?.[0]||'';
  const letters=typeof Intl.Segmenter==='function'
    ?[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(firstWord)].map(part=>part.segment)
    :Array.from(firstWord);
  low=1;high=letters.length;
  while(low<=high){
    const middle=Math.floor((low+high)/2),candidate=appendEllipsis(letters.slice(0,middle).join(''));
    if(fits(candidate)){best=candidate;low=middle+1;}
    else high=middle-1;
  }
  return best||'…';
}
