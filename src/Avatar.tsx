import type { Person } from './model';

export type AvatarSize = 'small' | 'medium' | 'large';

export function Avatar({person,name,size='medium'}:{person?:Person;name?:string;size?:AvatarSize}) {
  const initials=(person?.name||name||'').split(' ').map(part=>part[0]).slice(0,2).join('')||'?';
  return <span className="avatar" data-avatar-size={size} aria-hidden="true">{initials}</span>;
}
