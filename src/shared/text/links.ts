export type LinkedTextPart = {text:string;href?:string};

const candidatePattern=/(?<![\p{L}\p{N}_@])(?:(?:https?:\/\/|www\.)[^\s<>"'`]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s<>"'`]*)?)/giu;
const trailingPunctuation=/[.,!?;:]$/u;

function trimUrlPunctuation(value:string){
  let candidate=value;
  while(trailingPunctuation.test(candidate))candidate=candidate.slice(0,-1);
  for(const [close,open] of [[')','('],[']','['],['}','{']] as const){
    while(candidate.endsWith(close)&&candidate.split(close).length>candidate.split(open).length)candidate=candidate.slice(0,-1);
  }
  return candidate;
}

export function safeExternalHref(value:string):string|null{
  const href=/^https?:\/\//i.test(value)?value:/^www\./i.test(value)?`https://${value}`:`https://${value}`;
  try{
    const parsed=new URL(href);
    if(!['http:','https:'].includes(parsed.protocol)||!parsed.hostname||parsed.username||parsed.password)return null;
    return parsed.href;
  }catch{return null;}
}

export function linkedTextParts(value:string):LinkedTextPart[]{
  const text=String(value??''),parts:LinkedTextPart[]=[];
  let cursor=0;
  for(const match of text.matchAll(candidatePattern)){
    const start=match.index??0,candidate=trimUrlPunctuation(match[0]),href=safeExternalHref(candidate);
    if(!candidate||!href)continue;
    if(start>cursor)parts.push({text:text.slice(cursor,start)});
    parts.push({text:candidate,href});
    cursor=start+candidate.length;
  }
  if(cursor<text.length)parts.push({text:text.slice(cursor)});
  return parts.length?parts:[{text}];
}

/** Cleaner link text: no protocol or leading www, trailing slash removed, long links cut with an ellipsis. */
export function shortenLinkText(value:string,max=30):string{
  const stripped=String(value).replace(/^https?:\/\//i,'').replace(/^www\./i,'').replace(/\/$/,'');
  return stripped.length>max?`${stripped.slice(0,max-1)}…`:stripped;
}

/** Replaces every link in a block of text with its shortened form (used where the text is clamped and measured). */
export function shortenLinksInText(value:string,max=30):string{
  return linkedTextParts(value).map(part=>part.href?shortenLinkText(part.text,max):part.text).join('');
}
