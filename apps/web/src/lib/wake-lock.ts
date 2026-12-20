'use client';

import { useEffect } from 'react';

/** Mantém a tela ligada (totem e TV). */
export function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }).wakeLock;
    if (!wl) return;
    let s: Sentinel | null = null;
    const ask = () => {
      if (document.visibilityState === 'visible') wl.request('screen').then((x) => (s = x)).catch(() => {});
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      document.removeEventListener('visibilitychange', ask);
      s?.release().catch(() => {});
    };
  }, []);
}
