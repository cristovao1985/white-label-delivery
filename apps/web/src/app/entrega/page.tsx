'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { CourierError, CourierFrame, LocationSharer, StartRouteButton, StopCard, StoreContact, courierApi } from '@/components/deliveries/courier-pages';
import type { PublicStop, PublicStore } from '@/lib/routes';

/** Aberta pelo QR da comanda impressa: dados da entrega, cobrança e rota no mapa. */
function Delivery() {
  const token = useSearchParams().get('t') ?? '';
  const [data, setData] = useState<{ store: PublicStore; stop: PublicStop; route: { id: string; started: boolean } | null } | null>(null);
  const [error, setError] = useState(token ? '' : 'Link incompleto. Escaneie o QR da comanda de novo.');

  const load = useCallback(() => {
    courierApi<{ store: PublicStore; stop: PublicStop; route: { id: string; started: boolean } | null }>(`/public/delivery/${encodeURIComponent(token)}`).then(setData, (e) => setError(e.message));
  }, [token]);

  useEffect(() => {
    if (token) load();
  }, [token, load]);

  if (error) return <CourierError message={error} />;
  if (!data) return <p className="p-6 text-center text-zinc-500">Carregando…</p>;
  return (
    <CourierFrame store={data.store} title="Entrega">
      <title>Entrega</title>
      {data.route && !data.route.started && data.stop.status === 'dispatch' && (
        <StartRouteButton token={token} onStarted={load} label="Saí para a entrega" />
      )}
      {data.route?.started && data.stop.status === 'dispatch' && <LocationSharer token={token} />}
      <StopCard stop={data.stop} store={data.store} token={token} onDelivered={load} />
      <StoreContact store={data.store} />
    </CourierFrame>
  );
}

export default function DeliveryPage() {
  return (
    <Suspense>
      <Delivery />
    </Suspense>
  );
}
