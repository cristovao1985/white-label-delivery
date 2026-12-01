'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, auth, type Branding } from './api';

/** Preto ou branco, o que tiver mais contraste sobre a cor da marca. */
export function contrastColor(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#111111' : '#ffffff';
}

export function applyBrandColors(b: Pick<Branding, 'primaryColor' | 'secondaryColor'>) {
  const root = document.documentElement.style;
  root.setProperty('--brand-primary', b.primaryColor);
  root.setProperty('--brand-secondary', b.secondaryColor);
  root.setProperty('--brand-contrast', contrastColor(b.primaryColor));
}

const BrandContext = createContext<{ branding: Branding | null; reload: () => Promise<void> }>({
  branding: null,
  reload: async () => {},
});

export function BrandProvider({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState<Branding | null>(null);

  const apply = useCallback((b: Branding) => {
    setBranding(b);
    applyBrandColors(b);
    document.title = b.displayName;
  }, []);

  const reload = useCallback(async () => {
    if (auth.token) apply(await api<Branding>('/branding'));
  }, [apply]);

  useEffect(() => {
    if (!auth.token) return;
    api<Branding>('/branding').then(apply).catch(() => {});
  }, [apply]);

  return <BrandContext.Provider value={{ branding, reload }}>{children}</BrandContext.Provider>;
}

export const useBrand = () => useContext(BrandContext);
