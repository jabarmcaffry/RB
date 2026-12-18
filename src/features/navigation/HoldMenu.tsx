import type { ReactNode } from 'react';

/** Bottom panel with the controls for a post, reply or profile (opened by press and hold). */
export function HoldMenu({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return <div className="hold-menu-layer" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <div className="hold-menu-backdrop" onClick={onClose} />
    <div className="hold-menu" role="dialog" aria-modal="true" aria-label={label}>
      {children}
      <button type="button" className="hold-menu-cancel" autoFocus onClick={onClose}>Cancel</button>
    </div>
  </div>;
}
