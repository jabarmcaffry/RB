import { useEffect, useState } from 'react';
import { isPublicServer } from '../../shared/runtime/app-mode';

type Preview = { url: string; title: string; description: string; image: string | null; siteName: string; domain: string };

const linkPattern = /https?:\/\/[^\s<>"']+/i;
const requests = new Map<string, Promise<Preview | null>>();

function loadPreview(postId: string, text: string): Promise<Preview | null> {
  const key = `${postId}:${text}`;
  let request = requests.get(key);
  if (!request) {
    request = fetch(`/api/link-previews?post=${encodeURIComponent(postId)}`, { credentials: 'same-origin' })
      .then(response => (response.ok ? response.json() : { preview: null }))
      .then(payload => (payload?.preview as Preview | null) || null)
      .catch(() => null);
    requests.set(key, request);
  }
  return request;
}

/** A card for the first link in a post, when the linked page has Open Graph details. */
export function LinkPreview({ postId, text, enabled = true }: { postId: string; text: string; enabled?: boolean }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const wanted = enabled && isPublicServer() && linkPattern.test(text);
  useEffect(() => {
    setPreview(null); setImageFailed(false);
    if (!wanted) return;
    let active = true;
    void loadPreview(postId, text).then(result => { if (active) setPreview(result); });
    return () => { active = false; };
  }, [postId, text, wanted]);
  if (!preview) return null;
  return <a className="link-preview" href={preview.url} target="_blank" rel="noopener noreferrer nofollow ugc" onClick={event => event.stopPropagation()}>
    {preview.image && !imageFailed && <img src={preview.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />}
    <span className="link-preview-body">
      <span className="link-preview-site">{preview.siteName || preview.domain}</span>
      <strong>{preview.title}</strong>
      {preview.description && <span className="link-preview-description">{preview.description}</span>}
    </span>
  </a>;
}
