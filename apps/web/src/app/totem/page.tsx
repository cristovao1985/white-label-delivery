'use client';

import { useCallback, useEffect, useState } from 'react';
import { Kiosk } from '@/components/kiosk/kiosk';
import { Pairing } from '@/components/kitchen/pairing';
import { DEVICE_KEY, KIOSK_KEY, type DeviceKind } from '@/lib/kitchen';

/**
 * Totem de autoatendimento. Sem login: a tela mostra um código, a loja aprova no painel (Telas)
 * como Totem, e o cardápio abre sozinho. Pagamento no caixa.
 */
export default function TotemPage() {
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- acesso guardado só neste aparelho
    setToken(localStorage.getItem(KIOSK_KEY));
  }, []);

  const disconnected = useCallback(() => {
    localStorage.removeItem(KIOSK_KEY);
    setToken(null);
  }, []);

  const approved = useCallback((t: string, kind: DeviceKind) => {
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
