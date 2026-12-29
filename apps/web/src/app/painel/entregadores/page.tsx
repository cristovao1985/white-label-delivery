'use client';

import { useEffect, useState } from 'react';
import { CourierAppView } from '@/components/deliveries/courier-app-view';
import { ListView, NowView, ReportView } from '@/components/deliveries/views';
import { Alert, Select } from '@/components/ui';
import { useCan } from '@/lib/permissions';
import { api, type StoreSummary } from '@/lib/api';

const TABS = [
  { id: 'agora', label: 'Agora' },
  { id: 'acerto', label: 'Acerto' },
  { id: 'cadastro', label: 'Cadastro' },
  { id: 'app', label: 'App' },
] as const;
type Tab = (typeof TABS)[number]['id'];

export default function CouriersPage() {
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [tab, setTab] = useState<Tab>('agora');
  // atendente chama entregador (Agora); acerto e cadastro são do gerente
  const canManage = useCan()('couriers.manage');
  const tabs = TABS.filter((t) => t.id === 'agora' || canManage);
  const [error, setError] = useState('');

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((list) => {
        const active = list.filter((s) => s.isActive);
        setStores(active);
        setStoreId(active[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!stores) return <p className="text-zinc-500">Carregando…</p>;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">Entregadores</h1>
        {tab === 'agora' && stores.length > 1 && (
          <Select value={storeId} onChange={(e) => setStoreId(e.target.value)} className="w-48" aria-label="Loja">
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
        {tabs.length > 1 && (
          <div className="flex gap-1 rounded-full bg-white p-1 ring-1 ring-zinc-200 md:ml-auto">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`rounded-full px-3 py-1 text-sm ${tab === t.id ? 'bg-selected text-selected-contrast' : 'text-zinc-600 hover:bg-zinc-100'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
      </header>
      {tab === 'agora' && storeId && <NowView key={storeId} storeId={storeId} />}
      {tab === 'acerto' && <ReportView stores={stores} />}
      {tab === 'cadastro' && <ListView stores={stores} />}
      {tab === 'app' && <CourierAppView stores={stores} />}
    </div>
  );
}
