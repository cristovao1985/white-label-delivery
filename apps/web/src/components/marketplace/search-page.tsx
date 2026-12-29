'use client';

import { useSearchParams } from 'next/navigation';
import { Marketplace } from './marketplace';

/** A busca começa pelo texto do endereço (/buscar?q=Pizza), que acompanha o que a pessoa digita. */
export function SearchPage() {
  const q = useSearchParams().get('q') ?? '';
  return <Marketplace view="search" initialQuery={q.slice(0, 60)} />;
}
