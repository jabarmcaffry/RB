import { useEffect, useRef, useState } from 'react';

const THRESHOLD = 72;

/** Touch pull-down-to-refresh for pages that scroll with the window. Returns how far the visitor has pulled. */
export function usePullToRefresh(enabled: boolean, onRefresh: () => void) {
  const [pull, setPull] = useState(0);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;
  useEffect(() => {
    if (!enabled || !window.matchMedia('(pointer:coarse)').matches) return;
    let startY: number | null = null, distance = 0;
    const start = (event: TouchEvent) => {
      if (window.scrollY > 0 || event.touches.length !== 1 || document.body.style.overflow === 'hidden') { startY = null; return; }
      startY = event.touches[0].clientY; distance = 0;
    };
    const move = (event: TouchEvent) => {
      if (startY === null) return;
      const delta = event.touches[0].clientY - startY;
      if (delta <= 0 || window.scrollY > 0) { distance = 0; setPull(0); return; }
      distance = Math.min(delta * 0.5, THRESHOLD * 1.4);
      setPull(distance);
    };
    const end = () => {
      if (startY !== null && distance >= THRESHOLD) refreshRef.current();
      startY = null; distance = 0; setPull(0);
    };
    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', end, { passive: true });
    window.addEventListener('touchcancel', end, { passive: true });
    return () => {
      window.removeEventListener('touchstart', start); window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end); window.removeEventListener('touchcancel', end);
    };
  }, [enabled]);
  return { pull, ready: pull >= THRESHOLD };
}
