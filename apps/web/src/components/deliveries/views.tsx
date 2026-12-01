'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bike, Check, MessageCircle, Printer } from '@/components/icons';
import { Alert, Badge, Button, Card } from '@/components/ui';
import { api, formatBRL, type StoreSummary } from '@/lib/api';
import { VEHICLE_LABEL, describePay, type Courier, type CouriersNow, type Route } from '@/lib/deliveries';
import { PAYMENT_LABEL, formatPhone, minutesSince, subscribeOrders } from '@/lib/orders';
import { getRouteLink } from '@/lib/routes';
import { CourierModal } from './courier-modal';
import { printRoute } from './print-route';
import { routeWhatsAppUrl } from './dispatch-modal';

// ====================================================================== agora

export function NowView({ storeId }: { storeId: string }) {
  const [data, setData] = useState<CouriersNow | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(
    () =>
      api<CouriersNow>(`/stores/${storeId}/couriers/now`)
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [storeId],
  );

  // atualiza quando qualquer pedido da loja muda (despacho, entregue) e a cada 30 s
  useEffect(() => {
    load();
    const t = setInterval(() => {
      setNow(Date.now());
      load();
    }, 30_000);
    const unsubscribe = subscribeOrders(storeId, { onEvent: () => load(), onStatus: () => {} });
    return () => {
      clearInterval(t);
      unsubscribe();
    };
  }, [storeId, load]);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <p className="text-zinc-500">Carregando…</p>;
  if (!data.couriers.length && !data.unassignedRoutes.length) {
    return <p className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-zinc-500">Nenhum entregador ativo nesta loja. Cadastre na aba Cadastro.</p>;
  }

  const onRoute = data.couriers.filter((c) => c.status === 'on_route');
  const free = data.couriers.filter((c) => c.status === 'available');

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 text-sm">
        <Badge tone="emerald">{free.length} livre(s)</Badge>
        <Badge tone="amber">{onRoute.length} em rota</Badge>
        <Badge>{data.couriers.reduce((n, c) => n + c.today.deliveries, 0)} entrega(s) hoje</Badge>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {[...onRoute, ...free].map((c) => {
          const phone = c.phone.replace(/\D/g, '');
          return (
            <Card key={c.id}>
              <div className="flex flex-col gap-3">
                <header className="flex flex-wrap items-center gap-2">
                  <Bike aria-hidden strokeWidth={1.75} className="h-5 w-5 text-zinc-700" />
                  <h3 className="font-semibold">{c.name}</h3>
                  <span className="text-xs text-zinc-500">{VEHICLE_LABEL[c.vehicle]}</span>
                  <Badge tone={c.status === 'on_route' ? 'amber' : 'emerald'}>
                    {c.status === 'on_route' ? `Em rota há ${minutesSince(c.routes[0].departedAt, now)} min` : 'Livre'}
                  </Badge>
                  <a
                    href={`https://wa.me/55${phone}`}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-auto flex items-center gap-1 text-sm text-zinc-600 hover:underline"
                  >
                    <MessageCircle aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-700" />
                    {formatPhone(c.phone)}
                  </a>
                </header>
                {c.routes.map((r) => (
                  <RouteStops key={r.deliveryId} route={r} courier={c} />
                ))}
                <footer className="text-xs text-zinc-500">
                  Hoje: {c.today.deliveries} entrega(s) · {formatBRL(c.today.feeCents)} a receber
                  {c.payType === 'daily' && ' + diária'}
                </footer>
              </div>
            </Card>
          );
        })}
      </div>
      {data.unassignedRoutes.length > 0 && (
        <Card title="Saíram sem entregador definido">
          <div className="flex flex-col gap-3">
            {data.unassignedRoutes.map((r) => (
              <RouteStops key={r.deliveryId} route={r} />
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function RouteStops({ route, courier }: { route: Route; courier?: { name: string; phone: string } }) {
  const pending = route.orders.filter((s) => !s.deliveredAt).length;

  /** abre a aba já no clique (senão o navegador bloqueia) e manda para o link depois de gerar */
  async function open(kind: 'whatsapp' | 'page') {
    const w = window.open('', '_blank');
    try {
      const url = await getRouteLink(route.deliveryId);
      const target = kind === 'whatsapp' && courier ? routeWhatsAppUrl(courier.phone, courier.name, url, route.orders.length) : url;
      if (w) w.location.href = target;
      else window.location.href = target;
    } catch (e) {
      w?.close();
      alert((e as Error).message);
    }
  }

  return (
    <div className="flex flex-col gap-2">
    <ol className="flex flex-col divide-y divide-zinc-100 rounded-xl bg-zinc-50 text-sm">
      {route.orders.map((s) => (
        <li key={s.orderId} className="flex items-center gap-3 px-3 py-2">
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${s.deliveredAt ? 'bg-zinc-800 text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-300'}`}>
            {s.deliveredAt ? <Check aria-hidden strokeWidth={2.5} className="h-3.5 w-3.5" /> : s.stopSequence}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate">
              <span className="font-medium">#{s.number}</span> {s.customerName}
            </div>
            <div className="truncate text-xs text-zinc-500">
              {s.deliveryAddress ? `${s.deliveryAddress.neighborhood} · ${s.deliveryAddress.street}, ${s.deliveryAddress.number}` : ''}
            </div>
            <div className="text-xs text-zinc-600">
              {s.isPaid ? 'Já pago' : `Cobrar no ${s.paymentMethod ? PAYMENT_LABEL[s.paymentMethod as keyof typeof PAYMENT_LABEL].toLowerCase() : 'local'}`}
              {!s.isPaid && s.changeForCents ? ` · levar troco de ${formatBRL(s.changeForCents - s.totalCents)}` : ''}
            </div>
          </div>
          <div className="shrink-0 text-right text-sm font-medium">{formatBRL(s.totalCents)}</div>
        </li>
      ))}
    </ol>
    {pending > 0 && (
      <div className="flex flex-wrap gap-2 text-xs">
        {courier && (
          <button onClick={() => open('whatsapp')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-medium text-white hover:bg-emerald-700">
            <MessageCircle aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5" />
            Enviar rota
          </button>
        )}
        <button onClick={() => printRoute(route.deliveryId)} className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-zinc-700 hover:bg-zinc-50">
          <Printer aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5" />
          Imprimir rota
        </button>
        <button onClick={() => open('page')} className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-zinc-700 hover:bg-zinc-50">
          Ver rota do entregador
        </button>
      </div>
    )}
    </div>
  );
}

export { ReportView } from './report-view';

// =================================================================== cadastro

export function ListView({ stores }: { stores: StoreSummary[] }) {
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const [editing, setEditing] = useState<Courier | 'new' | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      api<Courier[]>('/couriers')
        .then(setCouriers)
        .catch((e) => setError(e.message)),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const storeName = (id: string) => stores.find((s) => s.id === id)?.name ?? '';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button onClick={() => setEditing('new')}>+ Novo entregador</Button>
      </div>
      <Alert>{error}</Alert>
      <Card>
        <ul className="divide-y divide-zinc-100">
          {couriers?.map((c) => (
            <li key={c.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm ${c.isActive ? '' : 'text-zinc-400'}`}>
              <div className="min-w-40 flex-1">
                <div className="font-medium">{c.name}</div>
                <div className="text-xs text-zinc-500">
                  {formatPhone(c.phone)} · {VEHICLE_LABEL[c.vehicle]}
                  {c.vehiclePlate ? ` ${c.vehiclePlate}` : ''}
                </div>
              </div>
              <div className="text-zinc-600 first-letter:uppercase">{describePay(c.payType, c.payValue)}</div>
              {stores.length > 1 && <div className="text-xs text-zinc-500">{c.storeIds.length ? c.storeIds.map(storeName).join(', ') : 'Todas as lojas'}</div>}
              {!c.isActive && <Badge>Inativo</Badge>}
              <Button variant="ghost" className="py-1" onClick={() => setEditing(c)}>
                Editar
              </Button>
            </li>
          ))}
          {couriers?.length === 0 && <li className="py-6 text-center text-zinc-400">Nenhum entregador cadastrado.</li>}
        </ul>
      </Card>
      {editing && (
        <CourierModal
          courier={editing === 'new' ? undefined : editing}
          stores={stores}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}
