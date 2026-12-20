'use client';

import { useCallback, useEffect, useState } from 'react';
import { Kiosk } from '@/components/kiosk/kiosk';
import { Pairing } from '@/components/kitchen/pairing';
import { DEVICE_KEY, KIOSK_KEY, TV_KEY, type DeviceKind } from '@/lib/kitchen';

/**
 * Totem de autoatendimento. Sem login: a tela mostra um código, a loja aprova no painel (Telas)
 * como Totem, e o cardápio abre sozinho. Pagamento no caixa.
 */
export default function TotemPage() {
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const mine = localStorage.getItem(KIOSK_KEY);
    // o aplicativo Android sempre abre /totem: se este aparelho é uma TV ou um monitor, vai para a tela dele
    const other = mine ? null : localStorage.getItem(TV_KEY) ? '/totem/tv' : localStorage.getItem(DEVICE_KEY) ? '/monitor' : null;
    if (other) {
      window.location.replace(other);
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- acesso guardado só neste aparelho
    setToken(mine);
  }, []);

  const disconnected = useCallback(() => {
    localStorage.removeItem(KIOSK_KEY);
    setToken(null);
  }, []);

  const approved = useCallback((t: string, kind: DeviceKind) => {
    if (kind === 'tv') {
      localStorage.setItem(TV_KEY, t);
      window.location.replace('/totem/tv');
      return;
    }
    // a loja escolheu um monitor da cozinha para esta tela
    if (kind !== 'totem') {
      localStorage.setItem(DEVICE_KEY, t);
      window.location.replace('/monitor');
      return;
    }
    localStorage.setItem(KIOSK_KEY, t);
    setToken(t);
  }, []);

  if (token === undefined) return <div className="min-h-screen bg-zinc-950" />;
  if (token) return <Kiosk token={token} onDisconnected={disconnected} />;
  return <Pairing title="Totem de autoatendimento" onApproved={approved} installable />;
}
