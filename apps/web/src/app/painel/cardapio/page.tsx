'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MenuEditor } from '@/components/menu/menu-editor';
import { MenuSheetModal } from '@/components/menu/menu-sheet-modal';
import { Alert, Button, Select } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';
import { useBrand } from '@/lib/brand';
import { shortCatalogUrl } from '@/lib/catalog-link';

export default function MenuPage() {
  const { branding } = useBrand();
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [error, setError] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((list) => {
        setStores(list);
        setStoreId(list[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!stores) return <p className="text-zinc-500">Carregando…</p>;
  if (!stores.length) {
    return (
      <p className="text-zinc-600">
        Cadastre uma loja antes de montar o cardápio.{' '}
        <Link href="/painel/lojas/nova" className="text-brand underline">
          Criar loja
        </Link>
      </p>
    );
  }
  const store = stores.find((s) => s.id === storeId);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">Cardápio</h1>
        {stores.length > 1 ? (
          <Select value={storeId} onChange={(e) => setStoreId(e.target.value)} className="w-48" aria-label="Loja">
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        ) : (
          <span className="text-zinc-500">{store?.name}</span>
        )}
        {branding?.slug && store && (
          <a href={shortCatalogUrl(branding, store.slug, stores.length)} target="_blank" rel="noreferrer" className="ml-auto text-sm font-medium text-brand hover:underline">
            Ver catálogo ↗
          </a>
        )}
      </header>
      <div className="-mt-2 flex flex-wrap items-center gap-2">
        <Button variant="ghost" className="px-3 py-1.5 text-sm" onClick={() => setSheetOpen(true)}>
          Importar / exportar planilha
        </Button>
        {/* atalho: o formato do cardápio fica na Identidade visual */}
        <Link href="/painel/marca" className="ml-auto text-xs text-zinc-500 hover:text-zinc-800 hover:underline">
          Formato do cardápio: <strong>{branding?.menuLayout === 'grid' ? 'Categorias em grade' : 'Lista'}</strong> · alterar
        </Link>
      </div>
      {storeId && <MenuEditor key={storeId + version} storeId={storeId} />}
      {sheetOpen && store && <MenuSheetModal storeId={store.id} storeName={store.name} onClose={() => setSheetOpen(false)} onImported={() => setVersion((v) => v + 1)} />}
    </div>
  );
}
