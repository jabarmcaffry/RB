import {appendEllipsis,slicePreviewParts} from './preview';
import {normalizedWords} from '../../domain/search-text';
const words=normalizedWords;
const terms=normalizedWords;

export type SearchExcerptPart = {text:string;match:boolean};
// Use the same word normalization as ranking, preserving the author's spelling.
export function searchExcerpt(body:string,query:string,maxWords=32):SearchExcerptPart[]{
  const text=body.replace(/\r\n?/gu,'\n').replace(/[^\S\n]+/gu,' ').trim();
  const wanted=new Set(terms(query));
  const tokens=[...text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)].map(match=>({
    start:match.index,end:match.index+match[0].length,word:words(match[0]).join(''),
  }));
  const hits=tokens.flatMap((token,index)=>wanted.has(token.word)?[index]:[]);
  if(!hits.length)return [{text,match:false}];
  const windowSize=Math.max(1,Math.floor(maxWords));
  let startWord=0,bestCoverage=-1,bestHits=-1;
  for(const hit of hits){
    const start=Math.max(0,Math.min(hit-Math.floor(windowSize/2),tokens.length-windowSize)),window=tokens.slice(start,start+windowSize);
    const matches=window.filter(token=>wanted.has(token.word));
    const coverage=new Set(matches.map(token=>token.word)).size;
    if(coverage>bestCoverage||(coverage===bestCoverage&&matches.length>bestHits)){
      startWord=start;bestCoverage=coverage;bestHits=matches.length;
    }
  }
  const endWord=Math.min(tokens.length,startWord+windowSize);
  let start=startWord===0?0:tokens[startWord].start;
  const firstHit=hits.find(index=>index>=startWord&&index<endWord);
  if(firstHit!==undefined){
    const lineStart=text.lastIndexOf('\n',tokens[firstHit].start-1)+1;
    if(lineStart>0){
      start=lineStart;
      while(start>0){
        const previousEnd=start-1,previousStart=text.lastIndexOf('\n',previousEnd-1)+1;
        if(!hits.some(index=>tokens[index].start>=previousStart&&tokens[index].start<start))break;
        start=previousStart;
      }
    }
  }
  let end=endWord===tokens.length?text.length:tokens[endWord-1].end;
  while(end<text.length&&/[.!?,;:…]/u.test(text[end]))end++;
  const parts:SearchExcerptPart[]=[];
  if(start>0)parts.push({text:'…',match:false});
  let cursor=start;
  const firstToken=tokens.findIndex(token=>token.start>=start);
  for(const token of tokens.slice(Math.max(0,firstToken),endWord)){
    if(!wanted.has(token.word))continue;
    if(token.start>cursor)parts.push({text:text.slice(cursor,token.start),match:false});
    parts.push({text:text.slice(token.start,token.end),match:true});cursor=token.end;
  }
  if(cursor<end)parts.push({text:text.slice(cursor,end),match:false});
  if(end<text.length&&parts.length){
    const ending=appendEllipsis(parts.map(part=>part.text).join(''));
    return [...slicePreviewParts(parts,0,ending.length-1),{text:'…',match:false}];
  }
  return parts;
}
