'use client';

import { useStandalone } from '@/components/install-app';
import { LOGIN_PATH } from '@/lib/pwa';

/**
 * "Área do lojista": some no app instalado do cliente (o lojista usa o app dele, "Lojista").
 * Link comum (recarrega a página), não <Link> do Next: o login precisa carregar com o manifesto
 * do app do lojista. Numa navegação interna o navegador ficaria com o do marketplace e
 * "Adicionar à Tela de Início"/"Instalar app" instalaria o app errado.
 */
export function StoreAreaLink({ className }: { className?: string }) {
  const standalone = useStandalone();
  if (standalone) return null;
  return (
    <a href={LOGIN_PATH} className={className}>
      Área do lojista
    </a>
  );
}
