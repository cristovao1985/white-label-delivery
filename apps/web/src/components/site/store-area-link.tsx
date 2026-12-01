'use client';

import Link from 'next/link';
import { useStandalone } from '@/components/install-app';
import { LOGIN_PATH } from '@/lib/pwa';

/**
 * "Área do lojista": some no app instalado do cliente (o lojista usa o app dele, "Lojista").
 * No navegador aparece normalmente.
 */
export function StoreAreaLink({ className }: { className?: string }) {
  const standalone = useStandalone();
  if (standalone) return null;
  return (
    <Link href={LOGIN_PATH} className={className}>
      Área do lojista
    </Link>
  );
}
