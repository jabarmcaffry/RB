import {PREVIEW_LINES} from '../../domain/model';
import {PreviewText} from '../../shared/ui/PreviewText';

export function SearchPreview({text,query,maxLines=PREVIEW_LINES}:{text:string;query:string;maxLines?:number}){
  return <PreviewText text={text} query={query} maxLines={maxLines}/>;
}
