'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { Base87Integration } from '@/components/integrations/base87-integration';
import { IfoodIntegration } from '@/components/integrations/ifood-integration';
import { NinetyNineIntegration } from '@/components/integrations/ninety-nine-integration';
import { QueroIntegration } from '@/components/integrations/quero-integration';
import { NeighborhoodsEditor } from '@/components/neighborhoods-editor';
import { OpeningHoursEditor } from '@/components/opening-hours-editor';
import { StoreForm } from '@/components/store-form';
import { Alert, Button } from '@/components/ui';
import { api, type Store } from '@/lib/api';
import { useBrand } from '@/lib/brand';
import { shortCatalogUrl } from '@/lib/catalog-link';

const TABS = [
  { id: 'dados', label: 'Dados e endereço' },
  { id: 'horarios', label: 'Horários' },
  { id: 'bairros', label: 'Bairros e taxas' },
  { id: 'integracoes', label: 'Integrações' },
] as const;

function StoreDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const tab = useSearchParams().get('aba') ?? 'dados';
  const [store, setStore] = useState<Store | null>(null);
  const [error, setError] = useState('');
  const [storeCount, setStoreCount] = useState(0);
  const { branding } = useBrand();
  // uma loja só: o link do cardápio dispensa o nome da unidade
  useEffect(() => {
    api<unknown[]>('/stores').then((l) => setStoreCount(l.length), () => {});
  }, []);

  const load = useCallback(() => api<Store>(`/stores/${id}`).then(setStore).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  async function togglePause() {
    if (!store) return;
    setStore(await api<Store>(`/stores/${id}/paused`, { method: 'PUT', json: { isPaused: !store.isPaused } }));
  }

  if (error) return <Alert>{error}</Alert>;
  if (!store) return <p className="text-zinc-500">Carregando…</p>;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div>
        <Link href="/painel" className="text-sm text-zinc-500 hover:underline">
          ← Lojas
        </Link>
        <header className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{store.name}</h1>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              store.isPaused ? 'bg-amber-100 text-amber-800' : store.isOpenNow ? 'bg-emerald-100 text-emerald-800' : 'bg-zinc-100 text-zinc-600'
            }`}
          >
            {store.isPaused ? (store.pausedUntil ? `Pausada até ${new Date(store.pausedUntil).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'Pausada') : store.isOpenNow ? 'Aberta agora' : 'Fechada agora'}
          </span>
          {branding?.slug && (
            <a
              href={shortCatalogUrl(branding, store.slug, storeCount)}
              target="_blank"
              rel="noreferrer"
              className="ml-auto text-sm font-medium text-brand hover:underline"
            >
              Ver catálogo ↗
            </a>
          )}
          <Button variant="ghost" className={branding?.slug ? '' : 'ml-auto'} onClick={togglePause}>
            {store.isPaused ? 'Retomar pedidos' : 'Pausar pedidos'}
          </Button>
        </header>
      </div>

      <nav aria-label="Partes do cadastro da loja" className="flex w-fit flex-wrap gap-1 rounded-2xl bg-white p-1 ring-1 ring-zinc-200 sm:rounded-full">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => router.replace(`/painel/lojas/${id}?aba=${t.id}`)}
            className={`whitespace-nowrap rounded-full px-3 py-1 text-sm ${tab === t.id ? 'bg-selected text-selected-contrast' : 'text-zinc-600 hover:bg-zinc-100'}`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'dados' && (
        <StoreForm
          initial={store}
          submitLabel="Salvar alterações"
          onSubmit={async (data) => {
            setStore(await api<Store>(`/stores/${id}`, { method: 'PATCH', json: data }));
          }}
        />
      )}
      {tab === 'horarios' && (
        <OpeningHoursEditor storeId={id} initialHours={store.openingHours} initialSpecial={store.specialHours} />
      )}
      {tab === 'bairros' && <NeighborhoodsEditor storeId={id} defaultCity={store.city} state={store.state} />}
      {tab === 'integracoes' && (
        <div className="flex flex-col gap-4">
          <IfoodIntegration storeId={id} />
          <NinetyNineIntegration storeId={id} />
          <QueroIntegration storeId={id} />
          <Base87Integration storeId={id} />
        </div>
      )}
    </div>
  );
}

export default function StoreDetailPage() {
  return (
    <Suspense>
      <StoreDetail />
    </Suspense>
  );
}
