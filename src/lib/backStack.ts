import {useEffect, useRef} from 'react';

interface BackEntry {
  id: string;
  onClose: () => void;
}

const stack: BackEntry[] = [];
let seq = 0;
let suppressNextPop = false;
let suppressTimer: number | null = null;
let pendingHistoryBackTimer: number | null = null;
let pendingBackEntryId: string | null = null;

function setSuppressPop(): void {
  suppressNextPop = true;
  if (suppressTimer !== null) window.clearTimeout(suppressTimer);
  suppressTimer = window.setTimeout(() => {
    suppressNextPop = false;
    suppressTimer = null;
  }, 400);
}

/**
 * Call at the very top of App.tsx's popstate listener.
 * Returns true if the popstate event was consumed by an open overlay
 * (or by closing an overlay programmatically), so App.tsx stays on the current page.
 */
export function consumeBackPop(state: unknown): boolean {
  if (suppressNextPop) {
    suppressNextPop = false;
    if (suppressTimer !== null) {
      window.clearTimeout(suppressTimer);
      suppressTimer = null;
    }
    return true;
  }
  if (stack.length === 0) return false;
  const top = stack[stack.length - 1];
  const stateObj = (state && typeof state === 'object' ? state : {}) as Record<string, unknown>;
  const activeOverlayId = typeof stateObj.kbOverlayId === 'string' ? stateObj.kbOverlayId : null;
  if (activeOverlayId !== top.id) {
    stack.pop();
    top.onClose();
    return true;
  }
  return false;
}

/**
 * Registers a LIFO back-button listener for any modal, drawer, mark sheet, or fullscreen mode.
 * Pressing the phone or browser Back button closes the overlay instead of leaving the page.
 */
export function useBackHandler(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    // If a cleanup history.back() was queued synchronously (e.g. StrictMode remount
    // or immediate modal swap), cancel it and replace the entry cleanly.
    const replacingQueued = pendingHistoryBackTimer !== null;
    if (replacingQueued && pendingHistoryBackTimer !== null) {
      window.clearTimeout(pendingHistoryBackTimer);
      pendingHistoryBackTimer = null;
      pendingBackEntryId = null;
    }

    const id = `kb-ov-${++seq}`;
    const entry: BackEntry = {
      id,
      onClose: () => onCloseRef.current(),
    };
    stack.push(entry);

    try {
      const nextState = {...(window.history.state || {}), kbOverlayId: id};
      if (replacingQueued) {
        window.history.replaceState(nextState, '', window.location.href);
      } else {
        window.history.pushState(nextState, '', window.location.href);
      }
    } catch {
      // Ignore history API errors inside restricted iframes.
    }

    return () => {
      const idx = stack.indexOf(entry);
      if (idx === -1) return; // Already popped by a real Back press.
      stack.splice(idx, 1);

      const curState = (window.history.state || {}) as Record<string, unknown>;
      if (curState.kbOverlayId === id) {
        pendingBackEntryId = id;
        pendingHistoryBackTimer = window.setTimeout(() => {
          pendingHistoryBackTimer = null;
          const targetId = pendingBackEntryId;
          pendingBackEntryId = null;
          const latestState = (window.history.state || {}) as Record<string, unknown>;
          if (targetId && latestState.kbOverlayId === targetId) {
            setSuppressPop();
            try {
              window.history.back();
            } catch {
              // Ignore history API errors.
            }
          }
        }, 20);
      }
    };
  }, [isOpen]);
}
