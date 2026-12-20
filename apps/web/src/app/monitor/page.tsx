'use client';

import { useCallback, useEffect, useState } from 'react';
import { KitchenDisplay } from '@/components/kitchen/kitchen-display';
import { Pairing } from '@/components/kitchen/pairing';
import { DEVICE_KEY, KIOSK_KEY, TV_KEY, type DeviceKind } from '@/lib/kitchen';

/**
 * Monitor da cozinha para TV e tablet. Sem login: a tela mostra um código, a loja aprova no
 * painel (Telas) escolhendo nome e local, e o monitor abre sozinho.
 */
export default function MonitorPage() {
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- acesso guardado só neste aparelho
    setToken(localStorage.getItem(DEVICE_KEY));
  }, []);

  const disconnected = useCallback(() => {
    localStorage.removeItem(DEVICE_KEY);
    setToken(null);
  }, []);

  const approved = useCallback((t: string, kind: DeviceKind) => {
    if (kind === 'tv') {
      localStorage.setItem(TV_KEY, t);
      window.location.replace('/totem/tv');
      return;
    }
    // a loja escolheu Totem para esta tela: abre o totem
    if (kind === 'totem') {
      localStorage.setItem(KIOSK_KEY, t);
      window.location.replace('/totem');
      return;
    }
    localStorage.setItem(DEVICE_KEY, t);
    setToken(t);
  }, []);

  if (token === undefined) return <div className="min-h-screen bg-zinc-950" />;
  if (token) return <KitchenDisplay device={{ token, onDisconnected: disconnected }} />;
  return <Pairing title="Monitor da cozinha" onApproved={approved} />;
}
