import { useEffect, useRef } from 'react';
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

/** Account dropdown under the header avatar. Tap outside or press Escape to close it. */
export function AccountMenu({ me, unread, showBeta, onClose, onProfile, onNotifications, onBeta, onSettings, onSignOut }: Props) {
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { firstRef.current?.focus({ preventScroll: true }); }, []);
  return <div className="account-menu-layer" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <div className="account-menu-backdrop" onClick={onClose} />
    <div id="account-menu" className="account-menu" role="menu" aria-label="Account">
      <button ref={firstRef} type="button" role="menuitem" className="account-menu-profile" onClick={onProfile}>
        <Avatar person={me} size="large" />
        <span className="account-menu-name"><strong>{me.name}<VerifiedBadge verified={me.verified} /></strong><small>@{me.username}</small></span>
      </button>
      <nav className="account-menu-nav" aria-label="Account">
        <button type="button" role="menuitem" onClick={onNotifications}><Bell size={19} />Notifications{unread > 0 && <strong className="account-menu-count">{unread > 99 ? '99+' : unread}</strong>}</button>
        {showBeta && <button type="button" role="menuitem" onClick={onBeta}><Users size={19} />Beta invitations</button>}
        <div className="menu-divider" role="separator" />
        <button type="button" role="menuitem" onClick={onSettings}><Settings size={19} />Settings</button>
        <button type="button" role="menuitem" onClick={onSignOut}><LogOut size={19} />Sign out</button>
      </nav>
    </div>
  </div>;
}
