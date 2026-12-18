import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { Bell, LogOut, Settings, Users } from 'lucide-react';
import type { Person } from '../../domain/model';
import { Avatar } from '../../shared/ui/Avatar';
import { VerifiedBadge } from '../../shared/ui/VerifiedBadge';

type Props = {
  me: Person;
  unread: number;
  showBeta: boolean;
  onClose: () => void;
  onProfile: () => void;
  onNotifications: () => void;
  onBeta: () => void;
  onSettings: () => void;
  onSignOut: () => void;
};

/** Left sidebar for the signed-in account. Swipe left, tap outside, or press Escape to close it. */
export function AccountDrawer({ me, unread, showBeta, onClose, onProfile, onNotifications, onBeta, onSettings, onSignOut }: Props) {
  const panelRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; dx: number; time: number; active: boolean } | null>(null);
  const dragged = useRef(false);

  const closeAnimated = () => {
    const panel = panelRef.current, backdrop = backdropRef.current;
    if (!panel) { onClose(); return; }
    panel.style.transition = 'transform .2s ease-out'; panel.style.transform = 'translateX(-100%)';
    if (backdrop) { backdrop.style.transition = 'opacity .2s ease-out'; backdrop.style.opacity = '0'; }
    window.setTimeout(onClose, 190);
  };
  const pointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse') return;
    drag.current = { x: event.clientX, y: event.clientY, dx: 0, time: Date.now(), active: false };
    dragged.current = false;
  };
  const pointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = drag.current, panel = panelRef.current;
    if (!state || !panel) return;
    const dx = event.clientX - state.x, dy = event.clientY - state.y;
    if (!state.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; }
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      state.active = true; dragged.current = true;
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer already released */ }
    }
    const shift = Math.min(0, dx);
    state.dx = shift;
    panel.style.transition = 'none'; panel.style.transform = `translateX(${shift}px)`;
    if (backdropRef.current) { backdropRef.current.style.transition = 'none'; backdropRef.current.style.opacity = String(Math.max(0, 1 + shift / panel.offsetWidth)); }
  };
  const pointerEnd = () => {
    const state = drag.current, panel = panelRef.current;
    drag.current = null;
    if (!state?.active || !panel) return;
    const quickFlick = state.dx < -40 && Date.now() - state.time < 260;
    if (state.dx < -panel.offsetWidth * 0.3 || quickFlick) { closeAnimated(); return; }
    panel.style.transition = 'transform .18s ease-out'; panel.style.transform = '';
    if (backdropRef.current) { backdropRef.current.style.transition = 'opacity .18s ease-out'; backdropRef.current.style.opacity = ''; }
  };

  return <div className="account-drawer-layer" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closeAnimated(); } }}>
    <div ref={backdropRef} className="account-drawer-backdrop" onClick={closeAnimated} />
    <aside ref={panelRef} id="account-drawer" className="account-drawer" role="dialog" aria-modal="true" aria-label="Account"
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={pointerEnd}
      onClickCapture={event => { if (dragged.current) { event.preventDefault(); event.stopPropagation(); dragged.current = false; } }}>
      <div className="account-drawer-head">
        <button type="button" className="account-drawer-profile" autoFocus onClick={onProfile}><Avatar person={me} size="large" /><span className="account-drawer-name"><strong>{me.name}<VerifiedBadge verified={me.verified} /></strong><small>@{me.username}</small></span></button>
      </div>
      <nav className="account-drawer-nav" aria-label="Account">
        <button type="button" onClick={onNotifications}><Bell size={20} />Notifications{unread > 0 && <strong className="account-drawer-count">{unread > 99 ? '99+' : unread}</strong>}</button>
        {showBeta && <button type="button" onClick={onBeta}><Users size={20} />Beta invitations</button>}
        <div className="menu-divider" />
        <button type="button" onClick={onSettings}><Settings size={20} />Settings</button>
        <button type="button" onClick={onSignOut}><LogOut size={20} />Sign out</button>
      </nav>
    </aside>
  </div>;
}
