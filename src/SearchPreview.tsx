import {PREVIEW_LINES} from './model';
import {PreviewText} from './PreviewText';

export function SearchPreview({text,query,maxLines=PREVIEW_LINES}:{text:string;query:string;maxLines?:number}){
  return <PreviewText text={text} query={query} maxLines={maxLines}/>;
}
