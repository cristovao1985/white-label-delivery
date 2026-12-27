'use client';

import { useCallback, useEffect, useState } from 'react';
import { Motorbike, Check, MessageCircle, Printer } from '@/components/icons';
import { Alert, Badge, Button, Card } from '@/components/ui';
import { api, formatBRL, type StoreSummary } from '@/lib/api';
import { POSITION_STALE_MIN, VEHICLE_LABEL, describePay, localCallTimes, type Courier, type CouriersNow, type Route } from '@/lib/deliveries';
import { formatPhone, minutesSince, paymentName, subscribeOrders } from '@/lib/orders';
import { getRouteLink } from '@/lib/routes';
import { whatsappLink } from '@/lib/whatsapp';
import { CourierModal } from './courier-modal';
import { printRoute } from './print-route';
import { routeWhatsAppUrl } from './dispatch-modal';
import { OrganizeRouteModal } from './organize-route-modal';
import { useStoreScope } from '@/lib/permissions';
import { CouriersMap, seenLabel } from './couriers-map';
import { CallBadge, QueueCard, presenceLabel } from './courier-queue';

// ====================================================================== agora

export function NowView({ storeId }: { storeId: string }) {
  const [data, setData] = useState<CouriersNow | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [organizing, setOrganizing] = useState<{ courierId: string | null; deliveryId?: string } | null>(null);

  const load = useCallback(
    () =>
      api<CouriersNow>(`/stores/${storeId}/couriers/now`)
        .then((d) => {
          setData(localCallTimes(d));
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

  // chamada em andamento: confere a resposta a cada 3 s (e o relógio da contagem a cada 1 s)
  const calling = !!data?.couriers.some((c) => c.call);
  useEffect(() => {
    if (!calling) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(load, 3000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [calling, load]);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <p className="text-zinc-500">Carregando…</p>;
  if (!data.couriers.length && !data.unassignedRoutes.length) {
    return <p className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-zinc-500">Nenhum entregador ativo nesta loja. Cadastre na aba Cadastro.</p>;
  }

  const onRoute = data.couriers.filter((c) => c.status === 'on_route');
  // na loja pela ordem da fila, depois voltando, depois os outros
  const rank = { in_store: 0, returning: 1, other_store: 2, away: 3, on_route: 4 } as const;
  const free = data.couriers
    .filter((c) => c.status === 'available')
    .sort((a, b) => rank[a.presence] - rank[b.presence] || (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
  const hasRoutes = onRoute.length > 0 || data.unassignedRoutes.length > 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 text-sm">
        <Badge tone="emerald">{free.filter((c) => c.presence === 'in_store').length} na loja</Badge>
        <Badge>{free.filter((c) => c.presence === 'returning').length} voltando</Badge>
        <Badge tone="amber">{onRoute.length} em rota</Badge>
        <Badge>{data.couriers.reduce((n, c) => n + c.today.deliveries, 0)} entrega(s) hoje</Badge>
      </div>
      <QueueCard storeId={storeId} data={data} now={now} onChanged={load} />
      {hasRoutes && (
        <Card>
          <div className="flex flex-col gap-2">
            <CouriersMap data={data} now={now} />
            <p className="text-xs text-zinc-500">
              🛵 verde: posição recebida nos últimos {POSITION_STALE_MIN} min · cinza: sem sinal (tela bloqueada ou página da rota fechada). O entregador
              compartilha pela página da rota, a cada 2 minutos.
            </p>
          </div>
        </Card>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {[...onRoute, ...free].map((c) => {
          const phone = c.phone.replace(/\D/g, '');
          return (
            <Card key={c.id}>
              <div className="flex flex-col gap-3">
                <header className="flex flex-wrap items-center gap-2">
                  <Motorbike aria-hidden strokeWidth={1.75} className="h-5 w-5 text-zinc-700" />
                  <h3 className="font-semibold">{c.name}</h3>
                  <span className="text-xs text-zinc-500">{VEHICLE_LABEL[c.vehicle]}</span>
                  <CallBadge call={c.call} now={now} />
                  <Badge tone={c.status === 'on_route' ? 'amber' : c.presence === 'in_store' ? 'emerald' : 'zinc'}>
                    {c.status !== 'on_route'
                      ? presenceLabel(c, now)
                      : c.routes.some((r) => r.started)
                        ? `Em rota há ${minutesSince(c.routes.find((r) => r.started)!.departedAt!, now)} min`
                        : `Aguardando saída há ${minutesSince(c.routes[0].assignedAt, now)} min`}
                  </Badge>
                  <a
                    href={whatsappLink(phone) ?? undefined}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-auto flex items-center gap-1 text-sm text-zinc-600 hover:underline"
                  >
                    <MessageCircle aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-700" />
                    {formatPhone(c.phone)}
                  </a>
                </header>
                {c.routes.map((r) => (
                  <div key={r.deliveryId} className="flex flex-col gap-1.5">
                    <RouteStatus route={r} now={now} onChanged={load} />
                    <PositionLine route={r} now={now} />
                    <RouteStops route={r} />
                  </div>
                ))}
                <RouteActions routes={c.routes} courier={c} onOrganize={() => setOrganizing({ courierId: c.id })} />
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
              <div key={r.deliveryId} className="flex flex-col gap-2">
                <RouteStatus route={r} now={now} onChanged={load} />
                <PositionLine route={r} now={now} />
                <RouteStops route={r} />
                <RouteActions routes={[r]} onOrganize={() => setOrganizing({ courierId: null, deliveryId: r.deliveryId })} />
              </div>
            ))}
          </div>
        </Card>
      )}
      {organizing && (
        <OrganizeRouteModal
          storeId={storeId}
          courierId={organizing.courierId}
          deliveryId={organizing.deliveryId}
          onClose={() => setOrganizing(null)}
          onSaved={() => {
            setOrganizing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

/** Onde está o entregador: atualizado há X min, sem sinal, ou não compartilhando. */
function PositionLine({ route, now }: { route: Route; now: number }) {
  if (!route.started) return null;
  const p = route.position;
  if (!p) return <p className="text-xs text-zinc-500">📍 Localização: o entregador não está compartilhando (abre na página da rota).</p>;
  const stale = minutesSince(p.seenAt, now) >= POSITION_STALE_MIN;
  return (
    <p className={`text-xs ${stale ? 'text-amber-700' : 'text-emerald-700'}`}>
      📍 {stale ? 'Sem sinal: última posição' : 'Localização atualizada'} {seenLabel(p.seenAt, now)} ·{' '}
      <a href={`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`} target="_blank" rel="noreferrer" className="underline">
        abrir no Google Maps
      </a>
    </p>
  );
}

/**
 * Situação da rota: aguardando saída (com o botão "Saiu", para quando o entregador não marca no celular)
 * ou em rota, indo para a próxima parada.
 */
function RouteStatus({ route, now, onChanged }: { route: Route; now: number; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const pending = route.orders.filter((s) => !s.deliveredAt);
  if (!pending.length) return null;

  if (!route.started) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
        <span>
          <strong>Aguardando saída</strong> há {minutesSince(route.assignedAt, now)} min · os clientes veem &quot;pronto, aguardando o entregador&quot;
        </span>
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/deliveries/${route.deliveryId}/start`, { method: 'POST' });
              onChanged();
            } catch (e) {
              alert((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
          className="ml-auto rounded-md bg-amber-900 px-2.5 py-1 font-medium text-white hover:bg-amber-800 disabled:opacity-60"
        >
          {busy ? 'Salvando…' : 'Saiu'}
        </button>
      </div>
    );
  }

  const nextIndex = route.orders.findIndex((s) => !s.deliveredAt);
  const next = route.orders[nextIndex];
  return (
    <div className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900">
      <strong>Em rota</strong>
      {route.departedAt ? ` há ${minutesSince(route.departedAt, now)} min` : ''} · indo para <strong>#{next.number}</strong> ({nextIndex + 1}ª parada)
    </div>
  );
}

function RouteStops({ route }: { route: Route }) {
  return (
    <ol className="flex flex-col divide-y divide-zinc-100 rounded-xl bg-zinc-50 text-sm">
      {route.orders.map((s, i) => (
        <li key={s.orderId} className="flex items-center gap-3 px-3 py-2">
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${s.deliveredAt ? 'bg-zinc-800 text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-300'}`}>
            {s.deliveredAt ? <Check aria-hidden strokeWidth={2.5} className="h-3.5 w-3.5" /> : i + 1}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate">
              <span className="font-medium">#{s.number}</span> {s.customerName}
            </div>
            <div className="truncate text-xs text-zinc-500">
              {s.deliveryAddress ? `${s.deliveryAddress.neighborhood} · ${s.deliveryAddress.street}, ${s.deliveryAddress.number}` : ''}
            </div>
            <div className="text-xs text-zinc-600">
              {s.isPaid ? 'Já pago' : `Cobrar no ${paymentName(s).toLowerCase() || 'local'}`}
              {!s.isPaid && s.changeForCents ? ` · levar troco de ${formatBRL(s.changeForCents - s.totalCents)}` : ''}
            </div>
          </div>
          <div className="shrink-0 text-right text-sm font-medium">{formatBRL(s.totalCents)}</div>
        </li>
      ))}
    </ol>
  );
}

/**
 * Ações da rota do entregador. Com mais de uma saída em aberto, imprimir/enviar pede
 * para organizar antes (junta tudo numa rota só, na ordem definida pela loja).
 */
function RouteActions({ routes, courier, onOrganize }: { routes: Route[]; courier?: { name: string; phone: string }; onOrganize: () => void }) {
  const pending = routes.reduce((n, r) => n + r.orders.filter((s) => !s.deliveredAt).length, 0);
  if (!pending) return null;
  const single = routes.length === 1 ? routes[0] : null;

  /** abre a aba já no clique (senão o navegador bloqueia) e manda para o link depois de gerar */
  async function open(route: Route, kind: 'whatsapp' | 'page') {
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

  const btn = 'inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-zinc-700 hover:bg-zinc-50';
  if (!single) {
    return (
      <div className="flex flex-col gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <span>
          Saiu {routes.length} vezes e está com {pending} entregas. Junte numa rota só e defina quem recebe primeiro para imprimir ou enviar.
        </span>
        <span>
          <button onClick={onOrganize} className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1.5 font-medium text-white hover:bg-zinc-800">
            <Printer aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5" />
            Organizar e imprimir rota
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2 text-xs">
      <button onClick={onOrganize} className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1.5 font-medium text-white hover:bg-zinc-800">
        Organizar rota
      </button>
      <button onClick={() => printRoute(single.deliveryId)} className={btn}>
        <Printer aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5" />
        Imprimir rota
      </button>
      {courier && (
        <button onClick={() => open(single, 'whatsapp')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-medium text-white hover:bg-emerald-700">
          <MessageCircle aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5" />
          Enviar rota
        </button>
      )}
      <button onClick={() => open(single, 'page')} className={btn}>
        Ver rota do entregador
      </button>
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
  // gerente de algumas lojas: entregador que atende todas fica só para ver (a API confere o resto)
  const restricted = !!useStoreScope();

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
              {(stores.length > 1 || restricted) && (
                <div className="text-xs text-zinc-500">
                  {c.storeIds.length ? c.storeIds.map(storeName).join(', ') : 'Todas as lojas'}
                  {c.otherStores ? ' e outras lojas' : ''}
                </div>
              )}
              {!c.isActive && <Badge>Inativo</Badge>}
              {restricted && (!c.storeIds.length || c.otherStores) ? (
                <span className="text-xs text-zinc-500" title="Também atende lojas que você não cuida: quem altera é o dono">
                  Só o dono altera
                </span>
              ) : (
                <Button variant="ghost" className="py-1" onClick={() => setEditing(c)}>
                  Editar
                </Button>
              )}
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
