import {useEffect, useRef, type ReactNode} from 'react';
import {X} from 'lucide-react';

type DialogProps = {
  title?: string;
  label?: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  account?: boolean;
};

export function Dialog({title, label, close, children, wide = false, account = false}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    const element = ref.current;
    return () => element?.close();
  }, []);
  if (account) return <dialog ref={ref} className="account-dialog" aria-labelledby="account-dialog-title"
    onCancel={event => {event.preventDefault(); close();}} onClick={event => {if (event.target === ref.current) close();}}>
    <div className="account-dialog-inner">
      <div className="account-dialog-bar">
        <div className="account-brand">
          <img className="brand-logo" src="/logo.svg" alt="" width={24} height={24}/>
          <span>Rebur</span><span className="beta-badge">Beta</span>
        </div>
        <button type="button" className="icon-button" onClick={close} aria-label="Close dialog"><X size={20}/></button>
      </div>
      <div className="account-dialog-body">{children}</div>
    </div>
  </dialog>;
  return <dialog ref={ref} className={wide ? 'legal-dialog' : undefined} onCancel={event => {event.preventDefault(); close();}} onClick={event => {if (event.target === ref.current) close();}} aria-label={label || title || 'Compose'}>
    <div className={`dialog-inner ${title ? '' : 'dialog-inner-plain'}`}>
      {title ? <div className="dialog-heading"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Close dialog"><X size={20}/></button></div> : <button className="icon-button plain-dialog-close" onClick={close} aria-label="Close dialog"><X size={20}/></button>}
      {children}
    </div>
  </dialog>;
}
