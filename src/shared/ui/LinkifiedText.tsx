import {linkedTextParts,shortenLinkText} from '../text/links';
import './linkified-text.css';

export function LinkifiedText({text}:{text:string}){
  return <>{linkedTextParts(text).map((part,index)=>part.href
    ?<a className="content-link" key={index} href={part.href} target="_blank" rel="noopener noreferrer" title={part.href} onClick={event=>event.stopPropagation()}>{shortenLinkText(part.text)}</a>
    :<span key={index}>{part.text}</span>)}</>;
}
