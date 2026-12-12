export function VerifiedBadge({verified}:{verified?:boolean}){
  if(verified!==true)return null;
  return <svg className="verified-badge" viewBox="0 0 24 24" role="img" aria-label="Verified account" focusable="false">
    <path fill="currentColor" d="m12 2.1 2.08 1.1 2.34-.12.96 2.15 2.1 1.06-.1 2.36L20.5 12l-1.12 2.08.1 2.36-2.1 1.06-.96 2.15-2.34-.12L12 20.6l-2.08-1.1-2.34.12-.96-2.15-2.1-1.06.1-2.36L3.5 12l1.12-2.08-.1-2.36 2.1-1.06.96-2.15 2.34.12z"/>
    <path d="m7.4 12.1 3.05 3.05 6.3-6.3" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
