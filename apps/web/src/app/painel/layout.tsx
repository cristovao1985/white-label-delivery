import { Suspense, type ReactNode } from 'react';
import { PanelShell } from '@/components/panel-shell';
import { appMetadata, appViewport } from '@/lib/pwa';

// Área logada, renderizada no navegador (o token fica no localStorage):
// não participa da validação de navegação instantânea do Next.
export const instant = false;

// app instalável (PC, Android e iPhone)
export const metadata = appMetadata;
export const viewport = appViewport;

export default function PainelLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <PanelShell>{children}</PanelShell>
    </Suspense>
  );
}
