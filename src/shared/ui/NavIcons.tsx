import type { SVGProps } from 'react';

const base: SVGProps<SVGSVGElement> = { viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false };

export function HomeIcon({ filled = false, ...props }: SVGProps<SVGSVGElement> & { filled?: boolean }) {
  return <svg {...base} {...props}><path d="M12 2.8 3.6 9.6a1.5 1.5 0 0 0-.6 1.2V20a1.6 1.6 0 0 0 1.6 1.6h4.6v-6.4a2.8 2.8 0 0 1 5.6 0v6.4h4.6A1.6 1.6 0 0 0 21 20v-9.2a1.5 1.5 0 0 0-.6-1.2Z" fill={filled ? 'currentColor' : 'none'} /></svg>;
}

export function ShortsIcon(props: SVGProps<SVGSVGElement>) {
  return <svg {...base} {...props}><rect x="6" y="2.5" width="12" height="19" rx="3.2" /><path d="M10.6 9.4v5.2a.5.5 0 0 0 .75.43l4.3-2.6a.5.5 0 0 0 0-.86l-4.3-2.6a.5.5 0 0 0-.75.43Z" fill="currentColor" stroke="none" /></svg>;
}

export function MessagesIcon(props: SVGProps<SVGSVGElement>) {
  return <svg {...base} {...props}><path d="M5.8 3.5h12.4A2.8 2.8 0 0 1 21 6.3v7.4a2.8 2.8 0 0 1-2.8 2.8h-6.1l-4.3 3.4a.5.5 0 0 1-.8-.4v-3H5.8A2.8 2.8 0 0 1 3 13.7V6.3a2.8 2.8 0 0 1 2.8-2.8Z" /><circle cx="8" cy="10" r="1.15" fill="currentColor" stroke="none" /><circle cx="12" cy="10" r="1.15" fill="currentColor" stroke="none" /><circle cx="16" cy="10" r="1.15" fill="currentColor" stroke="none" /></svg>;
}

export function ProfileIcon(props: SVGProps<SVGSVGElement>) {
  return <svg {...base} {...props}><circle cx="12" cy="7.4" r="4.1" /><path d="M3.8 21v-1a6.2 6.2 0 0 1 6.2-6.2h4A6.2 6.2 0 0 1 20.2 20v1Z" /></svg>;
}
