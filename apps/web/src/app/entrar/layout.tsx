import type { ReactNode } from 'react';
import { PwaSetup } from '@/components/install-app';
import { appMetadata, appViewport } from '@/lib/pwa';

// login também é página do app instalável (abre aqui quando a sessão expira)
export const metadata = { ...appMetadata, title: 'Entrar' };
export const viewport = appViewport;

export default function LoginLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PwaSetup />
      {children}
    </>
  );
}
