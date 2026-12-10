import type {ReactNode} from 'react';
import {ChevronDown, ChevronUp, LockKeyhole, X} from 'lucide-react';
import {Avatar} from '../../shared/ui/Avatar';
import {PersonName} from '../../shared/ui/PersonName';
import {PreviewText} from '../../shared/ui/PreviewText';
import type {Person} from '../../domain/model';
import type {PostAudience} from '../../domain/settings';

export function PostComposerAuthor({person, audience}: {person?: Person; audience: ReactNode}) {
  return <div className="result-meta">
    <div className="repost-identity"><span className="repost-profile"><Avatar person={person}/><PersonName person={person}/></span></div>
    {audience}
  </div>;
}

export function ComposerMediaRow({name, media, children}: {name: string; media: ReactNode; children?: ReactNode}) {
  return <div className="composer-media-row">
    <span className="composer-media-thumb">{media}</span>
    <span className="composer-media-name"><PreviewText text={name} maxLines={1}/></span>
    {children}
  </div>;
}

export function PostAudienceSelect({value, onChange, disabled}: {value: PostAudience; onChange: (value: PostAudience) => void; disabled?: boolean}) {
  return <label className="composer-audience">
    {value === 'private' && <LockKeyhole size={14} aria-hidden="true"/>}
    <select className="post-audience-select" aria-label="Post audience" value={value} disabled={disabled}
      onChange={event => onChange(event.target.value as PostAudience)}>
      <option value="everyone">Public</option><option value="followers">Friends</option><option value="private">Private · Only me</option>
    </select>
  </label>;
}

export function ComposerMediaControls({name, canMoveUp, canMoveDown, disabled, onMove, onRemove}: {
  name: string; canMoveUp: boolean; canMoveDown: boolean; disabled?: boolean;
  onMove: (direction: -1 | 1) => void; onRemove: () => void;
}) {
  return <span className="composer-media-controls">
    <button type="button" className="icon-button" aria-label={`Move ${name} up`} disabled={disabled || !canMoveUp} onClick={() => onMove(-1)}><ChevronUp size={16}/></button>
    <button type="button" className="icon-button" aria-label={`Move ${name} down`} disabled={disabled || !canMoveDown} onClick={() => onMove(1)}><ChevronDown size={16}/></button>
    <button type="button" className="icon-button" aria-label={`Remove ${name}`} disabled={disabled} onClick={onRemove}><X size={15}/></button>
  </span>;
}
