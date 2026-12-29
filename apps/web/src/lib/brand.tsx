'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, auth, type Branding } from './api';
import { brandVars } from './brand-colors';

export function applyBrandColors(b: Pick<Branding, 'primaryColor' | 'secondaryColor'>) {
  const root = document.documentElement.style;
  for (const [name, value] of Object.entries(brandVars(b))) root.setProperty(name, value);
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
