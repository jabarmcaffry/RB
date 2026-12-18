import { Plus, Search } from 'lucide-react';
import { HomeIcon, MessagesIcon, ProfileIcon } from '../../shared/ui/NavIcons';

type Props = {
  page: string;
  value: string;
  username: string;
  onNavigate: (page: string, value?: string) => void;
  onCreate: () => void;
};

const homePages = ['home', 'for-you', 'following'];

/** Mobile tab bar: Home, Search, Create, Messages, Profile. */
export function BottomNav({ page, value, username, onNavigate, onCreate }: Props) {
  const homeActive = page === 'for-you' || page === 'following';
  const searchActive = page === 'home' || page === 'search';
  const profileActive = page === 'profile' && value === username;
  return <nav className="bottom-nav" aria-label="Main navigation">
    <button type="button" className={`bottom-nav-item${homeActive ? ' active' : ''}`} aria-current={homeActive ? 'page' : undefined} onClick={() => onNavigate('for-you')}><HomeIcon filled={homePages.includes(page) && homeActive} /><span>Home</span></button>
    <button type="button" className={`bottom-nav-item${searchActive ? ' active' : ''}`} aria-current={searchActive ? 'page' : undefined} onClick={() => onNavigate('home')}><Search size={21} strokeWidth={1.8} aria-hidden="true" /><span>Search</span></button>
    <button type="button" className="bottom-nav-create" aria-label="Create post" onClick={onCreate}><Plus size={30} strokeWidth={2.8} aria-hidden="true" /></button>
    <button type="button" className={`bottom-nav-item${page === 'messages' ? ' active' : ''}`} aria-current={page === 'messages' ? 'page' : undefined} onClick={() => onNavigate('messages')}><MessagesIcon /><span>Messages</span></button>
    <button type="button" className={`bottom-nav-item${profileActive ? ' active' : ''}`} aria-current={profileActive ? 'page' : undefined} onClick={() => onNavigate('profile', username)}><ProfileIcon /><span>Profile</span></button>
  </nav>;
}
