'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { SwitchRow } from './order-list';
import { api, type Store } from '@/lib/api';
import { clock } from '@/lib/orders';

const CHOICES = [
  [15, '15 minutos'],
  [30, '30 minutos'],
  [60, '1 hora'],
  [null, 'Até eu retomar'],
] as const;

/**
 * Pausar e retomar os pedidos sem sair da tela de pedidos. Com tempo marcado, a loja volta sozinha.
 * `row`: linha com chave (plugin do WhatsApp); sem ela, chip no topo do quadro.
 */
export function PauseOrders({ storeId, row }: { storeId: string; row?: boolean }) {
  const [store, setStore] = useState<Pick<Store, 'isPaused' | 'pausedUntil' | 'isOpenNow'> | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<Store>(`/stores/${storeId}`).then(setStore).catch(() => {}), [storeId]);
  // outro aparelho pode pausar: confere de minuto em minuto, ao voltar para a tela e logo depois da hora marcada
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    window.addEventListener('focus', load);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', load);
    };
  }, [load]);
  const until = store?.isPaused ? store.pausedUntil : null;
  useEffect(() => {
    if (!until) return;
    const t = setTimeout(load, Math.max(0, new Date(until).getTime() - Date.now()) + 17_000);
    return () => clearTimeout(t);
  }, [until, load]);

  async function set(isPaused: boolean, minutes?: number | null) {
    setChoosing(false);
    setBusy(true);
    try {
      setStore(
        await api<Store>(`/stores/${storeId}/paused`, {
          method: 'PUT',
          json: { isPaused, ...(minutes ? { minutes } : {}) },
          notify: isPaused ? 'Pedidos pausados' : 'A loja voltou a receber pedidos',
        }),
      );
    } catch {
      load(); // o aviso do erro já apareceu
    } finally {
      setBusy(false);
    }
  }

  if (!store) return null;
  const note = 'Pausa o cardápio online e o totem. iFood, 99Food e Quero são pausados no aplicativo deles.';
  const choices = (
    <div className={row ? 'grid grid-cols-2 gap-2' : 'flex flex-col gap-1'}>
      {CHOICES.map(([min, label]) => (
        <button
          key={label}
          type="button"
          onClick={() => set(true, min)}
          className={`rounded-lg px-3 py-2 text-left text-sm font-medium text-zinc-800 ${row ? 'ring-1 ring-zinc-200 hover:ring-zinc-400' : 'hover:bg-zinc-100'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );

  if (row)
    return (
      <div>
        <SwitchRow
          icon={store.isPaused ? <Pause aria-hidden strokeWidth={1.75} className="h-4 w-4" /> : <Play aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
          label={store.isPaused ? 'Pedidos pausados' : 'Recebendo pedidos'}
          note={
            store.isPaused ? (until ? `Voltam sozinhos às ${clock(until)}.` : 'Ligue para voltar a receber.') : store.isOpenNow ? undefined : 'A loja está fechada agora pelo horário.'
          }
          checked={!store.isPaused}
          disabled={busy}
          onChange={() => (store.isPaused ? set(false) : setChoosing((v) => !v))}
        />
        {choosing && !store.isPaused && (
          <div className="flex flex-col gap-2 px-3 pb-3">
            <p className="text-xs text-zinc-600">Pausar por quanto tempo? {note}</p>
            {choices}
          </div>
        )}
      </div>
    );

  if (store.isPaused)
    return (
      <span className="flex items-center gap-2 rounded-full bg-amber-100 py-1 pl-3 pr-1 text-sm font-medium text-amber-900" role="status">
        <Pause aria-hidden strokeWidth={2} className="h-4 w-4" />
        {until ? `Pausada até ${clock(until)}` : 'Pedidos pausados'}
        <button type="button" disabled={busy} onClick={() => set(false)} className="rounded-full bg-amber-900 px-3 py-1 text-white hover:bg-amber-950 disabled:opacity-50">
          Retomar
        </button>
      </span>
    );

  return (
    <div className="relative">
      <button
        type="button"
        disabled={busy}
        onClick={() => setChoosing((v) => !v)}
        onKeyDown={(e) => e.key === 'Escape' && setChoosing(false)}
        aria-expanded={choosing}
        title="Pausar os pedidos do cardápio online"
        className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm text-zinc-700 ring-1 ring-zinc-200 hover:ring-zinc-400 disabled:opacity-50"
      >
        <span className={`h-2 w-2 rounded-full ${store.isOpenNow ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
        {store.isOpenNow ? 'Loja aberta' : 'Fechada pelo horário'}
        <span className="ml-1 flex items-center gap-1 font-medium text-zinc-900">
          <Pause aria-hidden strokeWidth={2} className="h-3.5 w-3.5" /> Pausar
        </span>
      </button>
      {choosing && (
        <>
          <button type="button" aria-label="Fechar" className="fixed inset-0 z-30 cursor-default" onClick={() => setChoosing(false)} />
          <div className="absolute left-0 top-full z-40 mt-2 w-64 rounded-xl bg-white p-2 shadow-xl ring-1 ring-zinc-200 max-sm:fixed max-sm:inset-x-4 max-sm:top-auto max-sm:w-auto">
            <p className="px-3 py-1 text-xs font-medium text-zinc-600">Pausar por quanto tempo?</p>
            {choices}
            <p className="px-3 pb-1 pt-2 text-xs text-zinc-500">{note}</p>
          </div>
        </>
      )}
    </div>
  );
}
