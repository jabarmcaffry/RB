import type {ReactNode} from 'react';
import {ArrowLeft} from 'lucide-react';
import './page-bar.css';

export function PageBar({title,onBack,backLabel='Go back',actions}:{title:string;onBack:()=>void;backLabel?:string;actions?:ReactNode}){
  return <header className="page-bar" aria-label={`${title} navigation`}>
    <div className="page-bar-inner">
      <button type="button" className="page-back" aria-label={backLabel} title={backLabel} onClick={onBack}><ArrowLeft size={21} strokeWidth={1.8}/></button>
      <span className="page-bar-title" title={title}>{title}</span>
      {actions&&<div className="page-bar-actions">{actions}</div>}
    </div>
  </header>;
}
