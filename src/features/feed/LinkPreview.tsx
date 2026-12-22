import { useEffect, useState } from 'react';
import { isPublicServer } from '../../shared/runtime/app-mode';

type Preview = { url: string; title: string; description: string; image: string | null; siteName: string; domain: string };

const linkPattern = /https?:\/\/[^\s<>"']+/i;
const requests = new Map<string, Promise<Preview | null>>();

function firstLink(text: string) {
  const match = linkPattern.exec(text);
  if (!match) return '';
  try { return new URL(match[0].replace(/[.,;:!?)\]}'"]+$/u, '')).href; } catch { return ''; }
}

const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));

// The version parameter changes whenever the link in the text changes, so an edited post never reuses an old cached preview.
async function fetchPreview(postId: string, link: string): Promise<Preview | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(`/api/link-previews?post=${encodeURIComponent(postId)}&v=${encodeURIComponent(link)}`, { credentials: 'same-origin' });
      if (!response.ok) return null;
      const payload = await response.json();
      // If the server still has the old text (an edit that has not been saved yet), try again shortly.
      if (payload?.link === link || !payload?.link && !link) return (payload?.preview as Preview | null) || null;
    } catch { return null; }
    await wait(1200);
  }
  return null;
}

function loadPreview(postId: string, text: string): Promise<Preview | null> {
  const link = firstLink(text), key = `${postId}:${link}`;
  let request = requests.get(key);
  if (!request) { request = fetchPreview(postId, link); requests.set(key, request); }
  return request;
}

/** A card for the first link in a post, when the linked page has Open Graph details. */
export function LinkPreview({ postId, text, enabled = true }: { postId: string; text: string; enabled?: boolean }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const wanted = enabled && isPublicServer() && !!firstLink(text);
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
