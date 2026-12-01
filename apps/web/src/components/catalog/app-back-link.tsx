'use client';

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { useStandalone } from '@/components/install-app';

/**
 * "← Lojas": volta para o marketplace quando a loja foi aberta pelo app instalado
 * (em tela cheia não existe o botão "voltar" do navegador).
 * Só no endereço da plataforma (/c/…); no link próprio da loja nunca aparece.
 */
export function AppBackLink({ base, className = '' }: { base: string; className?: string }) {
  const standalone = useStandalone();
  if (!standalone || !base.startsWith('/c/')) return null;
  return (
    <Link
      href="/"
      className={`inline-flex items-center gap-0.5 rounded-full bg-white/95 py-1.5 pl-2 pr-3 text-sm font-medium text-zinc-800 shadow ring-1 ring-black/5 backdrop-blur ${className}`}
    >
      <ChevronLeft aria-hidden className="h-4 w-4" />
      Lojas
    </Link>
  );
}
