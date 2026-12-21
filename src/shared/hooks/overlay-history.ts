import { useEffect, useRef } from 'react';

type Entry = { id: number; close: () => void };

const stack: Entry[] = [];
let nextId = 1;
let programmaticBacks = 0;
let listening = false;
let waiters: Array<() => void> = [];

function notifySettled() {
  if (programmaticBacks > 0) return;
  const ready = waiters;
  waiters = [];
  ready.forEach(resolve => resolve());
}

/** Resolves once any history entry removed by a just-closed overlay is really gone, so a navigation that follows is not undone by it. */
export async function overlayHistorySettled() {
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  if (programmaticBacks === 0) return;
  await new Promise<void>(resolve => {
    const timer = window.setTimeout(() => { programmaticBacks = 0; resolve(); }, 500);
    waiters.push(() => { window.clearTimeout(timer); resolve(); });
  });
}

function markerOf(state: unknown) {
  return (state as { reburOverlayId?: number } | null)?.reburOverlayId;
}

// Runs before the router's own popstate handler so overlay history entries never trigger a route change.
function onPopState(event: PopStateEvent) {
  if (programmaticBacks > 0) {
    programmaticBacks -= 1;
    event.stopImmediatePropagation();
    notifySettled();
    return;
  }
  const marker = markerOf(event.state);
  const top = stack[stack.length - 1];
  if (top && (marker === undefined || marker < top.id)) {
    event.stopImmediatePropagation();
    stack.pop();
    top.close();
    return;
  }
  if (marker !== undefined && !stack.some(entry => entry.id === marker)) {
    // An overlay entry whose overlay is already gone (the visitor navigated away from it): skip over it.
    event.stopImmediatePropagation();
    window.history.back();
  }
}

function listen() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('popstate', onPopState, true);
}

/** Makes the browser/phone Back gesture close an overlay instead of leaving the page. */
export function useOverlayHistory(open: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    listen();
    const id = nextId++;
    let closedByHistory = false;
    const entry: Entry = { id, close: () => { closedByHistory = true; closeRef.current(); } };
    stack.push(entry);
    try { window.history.pushState({ ...(window.history.state || {}), reburOverlayId: id }, ''); } catch { /* history unavailable */ }
    return () => {
      const index = stack.indexOf(entry);
      if (index >= 0) stack.splice(index, 1);
      // Closed from the interface: remove the entry we added, unless the page already moved on.
      if (!closedByHistory && markerOf(window.history.state) === id) {
        programmaticBacks += 1;
        window.history.back();
      }
    };
  }, [open]);
}
