'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { WaitersView } from '@/components/waiters/waiters-view';
import { Alert } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';

export default function WaitersPage() {
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((list) => setStores(list.filter((s) => s.isActive && s.useWaiters)))
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!stores) return <p className="text-zinc-500">Carregando…</p>;
  if (!stores.length)
    return (
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold md:text-2xl">Garçons</h1>
        <p className="text-zinc-600">
          Nenhuma loja usa garçons. Para ligar, abra a loja em{' '}
          <Link href="/painel" className="text-brand underline">
            Lojas
          </Link>{' '}
          → Dados e marque &quot;Usar garçons&quot;.
        </p>
      </div>
    );
  return <WaitersView stores={stores} />;
}
