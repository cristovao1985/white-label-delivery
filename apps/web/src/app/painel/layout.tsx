import { Suspense, type ReactNode } from 'react';
import { PanelShell } from '@/components/panel-shell';

// Área logada, renderizada no navegador (o token fica no localStorage):
// não participa da validação de navegação instantânea do Next.
export const instant = false;

export default function PainelLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <PanelShell>{children}</PanelShell>
    </Suspense>
  );
}
