'use client';

import { Printer } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui';
import { notify } from '@/lib/notify';
import { readSetup } from '@/lib/printers';
import { dismissSlipHint, onSlipChange, setAutoSlip, slipUndecided } from '@/lib/table-slip';

/**
 * A comanda da mesa é ligada em cada computador. Enquanto ninguém decidiu neste, a tela Mesas lembra: sem isso, o
 * garçom abre a mesa pelo celular e o papel não sai no caixa, sem nenhuma explicação.
 */
export function AutoSlipHint({ storeId }: { storeId: string }) {
  const show = useSyncExternalStore(
    onSlipChange,
    // celular e tablet não têm a impressora do caixa
    () => slipUndecided(storeId) && window.matchMedia('(pointer: fine)').matches,
    () => false,
  );
  if (!show) return null;
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-white px-4 py-2.5 text-sm ring-1 ring-zinc-200">
      <Printer aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0 text-zinc-600" />
      <p className="min-w-60 flex-1 text-zinc-800">
        <strong className="text-zinc-950">A comanda da mesa não sai sozinha neste computador.</strong> Ligue se a impressora do caixa fica aqui.
      </p>
      <span className="flex gap-2">
        <Button variant="ghost" className="px-3 py-1.5 text-sm" onClick={() => dismissSlipHint(storeId)}>
          Não usar aqui
        </Button>
        <Button
          className="px-3 py-1.5 text-sm"
          onClick={() => {
            setAutoSlip(storeId, true);
            if (readSetup()?.printers.cashier) notify.success('Comanda automática ligada', 'Sai ao abrir a próxima mesa, com o painel aberto.');
            else notify.info('Comanda automática ligada', 'Para sair sem a janela de impressão, escolha a impressora do caixa em Impressoras.');
          }}
        >
          Ligar
        </Button>
      </span>
    </div>
  );
}
