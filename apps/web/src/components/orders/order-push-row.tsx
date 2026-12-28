'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { BellRing } from 'lucide-react';
import { auth } from '@/lib/api';
import { disableStaffPush, enableStaffPush, refreshStaffPush, staffPushState, type PushState } from '@/lib/push';
import { SwitchRow } from './order-list';

const noop = () => () => {};

/** "Avisar com a tela bloqueada": pedido novo desta loja chega como notificação neste aparelho, com o painel fechado. */
export function OrderPushRow({ storeId }: { storeId: string }) {
  const initial = useSyncExternalStore(noop, () => (auth.support ? 'unsupported' : staffPushState(storeId)), () => null);
  const [changed, setChanged] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const state = changed ?? initial;

  useEffect(() => {
    if (!auth.support) void refreshStaffPush(storeId);
  }, [storeId]);

  if (!state || state === 'unsupported') return null;

  async function toggle() {
    setBusy(true);
    setError('');
    try {
      setChanged(state === 'on' ? await disableStaffPush(storeId) : await enableStaffPush(storeId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const note =
    error ||
    (busy
      ? 'Aguarde…'
      : state === 'ios-install'
        ? 'No iPhone, instale o painel antes: Compartilhar → Adicionar à Tela de Início.'
        : state === 'denied'
          ? 'As notificações estão bloqueadas. Libere nas configurações do navegador ou do aplicativo.'
          : state === 'on'
            ? 'Pedido novo chega como notificação, mesmo com o painel fechado.'
            : 'Receba o pedido novo como notificação, mesmo com o painel fechado.');

  return <SwitchRow icon={<BellRing aria-hidden strokeWidth={1.75} className="h-4 w-4" />} label="Avisar com a tela bloqueada" note={note} checked={state === 'on'} disabled={busy || state === 'ios-install' || state === 'denied'} onChange={toggle} />;
}
