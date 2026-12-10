import type {Person} from '../../domain/model';

export function PersonName({person}: {person?: Person}) {
  return <span className="repost-person"><strong>{person?.name || 'Deleted profile'}</strong><span>@{person?.username || 'unknown'}</span></span>;
}
