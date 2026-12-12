import type {Person} from '../../domain/model';
import {VerifiedBadge} from './VerifiedBadge';

export function PersonName({person}: {person?: Person}) {
  return <span className="repost-person"><strong>{person?.name || 'Deleted profile'}<VerifiedBadge verified={person?.verified}/></strong><span>@{person?.username || 'unknown'}</span></span>;
}
