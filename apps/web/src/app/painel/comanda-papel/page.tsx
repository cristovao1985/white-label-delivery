'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { PaperTabSetupView } from '@/components/tabs/paper-tab-setup';
import { TableSlipSetup } from '@/components/tabs/table-slip-setup';

const KINDS = [
  { id: 'slip', label: 'Comanda da mesa', note: 'Impressa ao abrir a mesa, com QR Code' },
  { id: 'paper', label: 'Para marcar à mão', note: 'Bolinhas lidas pela câmera' },
] as const;

/** Comandas: a da mesa (QR Code e código de barras) e a de papel para marcar à mão. */
export default function TabsPage() {
  return (
    <Suspense>
      <Tabs />
    </Suspense>
  );
}

function Tabs() {
  const marked = useSearchParams().get('tipo') === 'mao';
  const [kind, setKind] = useState<(typeof KINDS)[number]['id']>(marked ? 'paper' : 'slip');
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <h1 className="text-xl font-semibold md:text-2xl">Comandas</h1>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-200 p-1">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            aria-pressed={kind === k.id}
            onClick={() => setKind(k.id)}
            className={`min-h-12 rounded-lg px-3 py-1.5 text-center ${kind === k.id ? 'bg-white shadow-sm' : 'text-zinc-700 hover:bg-zinc-100'}`}
          >
            <span className="block font-medium">{k.label}</span>
            <span className="block text-xs text-zinc-600">{k.note}</span>
          </button>
        ))}
      </div>
      {kind === 'slip' ? <TableSlipSetup /> : <PaperTabSetupView />}
    </div>
  );
}
