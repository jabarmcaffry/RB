export function VerifiedBadge({verified}:{verified?:boolean}){
  if(verified!==true)return null;
  return <svg className="verified-badge" viewBox="0 0 24 24" role="img" aria-label="Verified account" focusable="false">
    <circle cx="12" cy="12" r="10" fill="currentColor"/>
    <path d="m7.4 12.1 3.05 3.05 6.3-6.3" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
