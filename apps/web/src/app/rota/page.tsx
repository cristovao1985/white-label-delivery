'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { CourierError, CourierFrame, FullRouteButton, LocationSharer, StartRouteButton, StopCard, StoreContact, courierApi } from '@/components/deliveries/courier-pages';
import type { PublicStop, PublicStore } from '@/lib/routes';

interface RouteData {
  store: PublicStore;
  route: { id: string; status: string; started: boolean; departedAt: string | null; courierName: string | null };
  stops: PublicStop[];
}

/** Rota do entregador (link enviado pelo WhatsApp): paradas na ordem, navegação e "Entreguei". */
function CourierRoute() {
  const token = useSearchParams().get('t') ?? '';
  const [data, setData] = useState<RouteData | null>(null);
  const [error, setError] = useState(token ? '' : 'Link incompleto. Peça o link da rota de novo à loja.');

  const load = useCallback(() => {
    courierApi<RouteData>(`/public/route/${encodeURIComponent(token)}`).then(setData, (e) => setError(e.message));
  }, [token]);

  useEffect(() => {
    if (token) load();
  }, [token, load]);

  if (error) return <CourierError message={error} />;
  if (!data) return <p className="p-6 text-center text-zinc-500">Carregando…</p>;

  const done = data.stops.filter((s) => s.deliveredAt || s.status === 'completed').length;
  const toCollect = data.stops.filter((s) => !s.isPaid && !s.deliveredAt && s.status === 'dispatch').reduce((n, s) => n + s.totalCents, 0);
  return (
    <CourierFrame store={data.store} title={`Rota${data.route.courierName ? ` de ${data.route.courierName}` : ''} · ${done} de ${data.stops.length} entregues`}>
      <title>Rota de entrega</title>
      {done < data.stops.length && !data.route.started && <StartRouteButton token={token} onStarted={load} />}
      {done < data.stops.length && data.route.started && <LocationSharer token={token} />}
      {done < data.stops.length ? (
        <FullRouteButton store={data.store} stops={data.stops} />
      ) : (
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-center font-semibold text-emerald-900">Rota concluída. Bom trabalho!</p>
      )}
      {toCollect > 0 && (
        <p className="text-center text-sm text-zinc-600">
          A cobrar nesta rota: <strong>{(toCollect / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong>
        </p>
      )}
      {data.stops.map((s, i) => (
        <StopCard key={s.orderId} stop={s} store={data.store} index={i + 1} token={token} onDelivered={load} />
      ))}
      <StoreContact store={data.store} />
    </CourierFrame>
  );
}

export default function RoutePage() {
  return (
    <Suspense>
      <CourierRoute />
    </Suspense>
  );
}
