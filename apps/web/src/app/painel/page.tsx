'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';

export default function StoresPage() {
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then(setStores)
      .catch((e) => setError(e.message));
  }, []);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Lojas</h1>
        <Link href="/painel/lojas/nova">
          <Button>Nova loja</Button>
        </Link>
      </header>
      <Alert>{error}</Alert>

      {stores?.length === 0 && (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center text-zinc-600">
          Você ainda não tem lojas. Cadastre a primeira para montar o cardápio e receber pedidos.
        </div>
      )}

      <ul className="grid gap-3 sm:grid-cols-2">
        {stores?.map((s) => (
          <li key={s.id}>
            <Link
              href={`/painel/lojas/${s.id}`}
              className="flex flex-col gap-1 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm transition hover:border-brand"
            >
              <span className="flex items-center justify-between">
                <span className="font-medium">{s.name}</span>
                <StatusBadge store={s} />
              </span>
              <span className="text-sm text-zinc-500">
                {s.city}/{s.state} · /{s.slug}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatusBadge({ store }: { store: StoreSummary }) {
  const [label, cls] = !store.isActive
    ? ['Inativa', 'bg-zinc-100 text-zinc-600']
    : store.isPaused
      ? ['Pausada', 'bg-amber-100 text-amber-800']
      : ['Ativa', 'bg-emerald-100 text-emerald-800'];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span>;
}
