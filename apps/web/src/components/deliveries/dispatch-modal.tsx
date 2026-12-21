'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Printer, Route as RouteIcon } from '@/components/icons';
import { parseMapsLink } from '@/components/store-form';
import { Alert, Button, Modal } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import { VEHICLE_LABEL, type CouriersNow } from '@/lib/deliveries';
import { STATUS_LABEL, type BoardOrder } from '@/lib/orders';
import { getRouteLink, type RoutePlan } from '@/lib/routes';
import { OrganizeRouteModal } from './organize-route-modal';
import { printRoute } from './print-route';

const NO_COURIER = 'none';

/**
 * "Quem vai levar?": escolhe o entregador e, opcionalmente, junta outros pedidos
 * de entrega na mesma rota. Os pedidos vão para a coluna "Entrega".
 * Com mais de um pedido, monta a ordem mais curta das paradas (dá para ajustar à mão).
 */
export type DispatchMode = 'dispatch' | 'complete' | 'assign';

type PlanInfo = Pick<RoutePlan, 'roundTripKm' | 'originalRoundTripKm'> & { stops: Map<string, RoutePlan['stops'][number]>; manual: boolean };

const SOURCE_LABEL = { approximate: 'local aproximado', manual: 'local ajustado', geocoded: '', gps: '' } as const;

export function DispatchModal({
  storeId,
  order,
  candidates,
  mode = 'dispatch',
  onClose,
  onDone,
}: {
  storeId: string;
  order: BoardOrder;
  /** dispatch: saiu para entrega · complete: já foi entregue ("Quem entregou?") · assign: corrigir entregador */
  mode?: DispatchMode;
  /** outros pedidos de entrega que podem ir junto */
  candidates: BoardOrder[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [data, setData] = useState<CouriersNow | null>(null);
  const [courierId, setCourierId] = useState<string>('');
  /** pedidos da rota, na ordem de entrega */
  const [sequence, setSequence] = useState<string[]>([order.id]);
  const [plan, setPlan] = useState<PlanInfo | null>(null);
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState('');
  const planReq = useRef(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState<{ deliveryId: string; courier: { id: string; name: string; phone: string; pendingBefore: number } | null } | null>(null);

  const byId = new Map([order, ...candidates].map((o) => [o.id, o]));

  useEffect(() => {
    api<CouriersNow>(`/stores/${storeId}/couriers/now`)
      .then((d) => {
        setData(d);
        // corrigir: começa no entregador atual; senão, quem aceitou a chamada, o primeiro da fila ou o primeiro livre
        const current = mode === 'assign' ? d.couriers.find((c) => c.name === order.courierName) : undefined;
        const accepted = d.couriers.find((c) => c.call?.status === 'accepted');
        const queued = d.couriers.filter((c) => c.presence === 'in_store').sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0))[0];
        setCourierId(current?.id ?? accepted?.id ?? queued?.id ?? d.couriers.find((c) => c.status === 'available')?.id ?? d.couriers[0]?.id ?? NO_COURIER);
      })
      .catch((e) => setError(e.message));
  }, [storeId, mode, order.courierName]);

  /** Ordem mais curta (a API localiza os endereços que ainda não têm ponto no mapa). */
  async function optimize(ids: string[]) {
    const n = ++planReq.current;
    setPlanError('');
    if (ids.length < 2 || mode === 'complete') {
      setPlan(null);
      setPlanning(false);
      return;
    }
    setPlanning(true);
    try {
      const p = await api<RoutePlan>(`/stores/${storeId}/route-plan`, { method: 'POST', json: { orderIds: ids }, notify: false });
      if (n !== planReq.current) return; // seleção mudou enquanto calculava
      setSequence(p.stops.map((s) => s.orderId));
      setPlan({ roundTripKm: p.roundTripKm, originalRoundTripKm: p.originalRoundTripKm, stops: new Map(p.stops.map((s) => [s.orderId, s])), manual: false });
    } catch (e) {
      if (n === planReq.current) setPlanError((e as Error).message);
    } finally {
      if (n === planReq.current) setPlanning(false);
    }
  }

  function toggle(id: string, on: boolean) {
    const next = on ? [...sequence, id] : sequence.filter((x) => x !== id);
    setSequence(next);
    optimize(next);
  }

  function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= sequence.length) return;
    const next = [...sequence];
    [next[i], next[j]] = [next[j], next[i]];
    setSequence(next);
    setPlan((p) => (p ? { ...p, manual: true } : p));
  }

  async function fixLocation(id: string) {
    const o = byId.get(id);
    const text = prompt(
      `Local de entrega do #${o?.number} (${o?.deliveryAddress?.street}, ${o?.deliveryAddress?.number}).\n\nNo Google Maps, ache o endereço, toque em Compartilhar e cole o link aqui (ou as coordenadas):`,
    );
    if (!text) return;
    const point = parseMapsLink(text);
    if (!point) return setPlanError('Não achei as coordenadas nesse link. Use o link completo do Google Maps (não o curto maps.app.goo.gl) ou "-8.41, -37.05".');
    try {
      await api(`/orders/${id}/location`, { method: 'PUT', json: point, notify: false });
      await optimize(sequence);
    } catch (e) {
      setPlanError((e as Error).message);
    }
  }

  async function dispatch() {
    setSaving(true);
    setError('');
    try {
      const chosen = courierId === NO_COURIER ? null : courierId;
      if (mode === 'assign') {
        await api(`/orders/${order.id}/courier`, { method: 'PUT', json: { courierId: chosen } });
      } else {
        const r = await api<{ deliveryId: string }>(`/stores/${storeId}/deliveries`, {
          method: 'POST',
          json: { courierId: chosen, orderIds: sequence, ...(mode === 'complete' ? { complete: true } : {}) },
        });
        const courier = data?.couriers.find((c) => c.id === chosen);
        // saiu para entrega: oferece imprimir a rota e (com entregador) mandar pelo WhatsApp
        if (mode === 'dispatch') {
          // pedidos desta tela que ele já levava (troca de rota) não contam como "já estava com"
          const pendingBefore = courier ? courier.routes.flatMap((rt) => rt.orders).filter((o) => !o.deliveredAt && !sequence.includes(o.orderId)).length : 0;
          setSent({ deliveryId: r.deliveryId, courier: courier ? { id: courier.id, name: courier.name, phone: courier.phone, pendingBefore } : null });
          setSaving(false);
          return;
        }
      }
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  // já estava na rua com outras entregas: junta tudo numa rota e a loja define a ordem
  if (sent?.courier && sent.courier.pendingBefore > 0) {
    return (
      <OrganizeRouteModal
        storeId={storeId}
        courierId={sent.courier.id}
        autoOptimize
        intro={`${sent.courier.name} já estava com ${sent.courier.pendingBefore} ${sent.courier.pendingBefore === 1 ? 'entrega' : 'entregas'}. Juntamos com as novas na ordem mais curta: confira quem recebe primeiro e imprima a rota.`}
        onClose={onDone}
        onSaved={onDone}
      />
    );
  }
  if (sent) return <SendRouteModal deliveryId={sent.deliveryId} courier={sent.courier} stops={sequence.length} onClose={onDone} />;

  const count = sequence.length;
  const others = candidates.filter((o) => o.id !== order.id);

  return (
    <Modal
      title={mode === 'dispatch' ? `Quem vai levar o #${order.number}?` : mode === 'complete' ? `Quem entregou o #${order.number}?` : `Entregador do #${order.number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={dispatch} disabled={saving || !data || !courierId || planning}>
            {saving
              ? 'Salvando…'
              : planning
                ? 'Montando a rota…'
                : mode === 'complete'
                  ? count > 1
                    ? `Concluir ${count} pedidos`
                    : 'Concluir entrega'
                  : mode === 'assign'
                    ? 'Salvar'
                    : count > 1
                      ? `Despachar ${count} pedidos`
                      : 'Despachar'}
          </Button>
        </>
      }
    >
      {!data ? (
        error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando entregadores…</p>
      ) : (
        <div className="flex flex-col gap-5 text-sm">
          <section>
            <h3 className="mb-2 font-medium">Entregador</h3>
            {data.couriers.length === 0 && (
              <p className="mb-2 rounded-lg bg-zinc-100 px-3 py-2 text-zinc-600">
                Nenhum entregador ativo.{' '}
                <Link href="/painel/entregadores" className="font-medium text-brand underline">
                  Cadastrar entregadores
                </Link>
              </p>
            )}
            <div className="flex flex-col gap-2">
              {data.couriers.map((c) => (
                <Option key={c.id} checked={courierId === c.id} onSelect={() => setCourierId(c.id)}>
                  <span className="flex-1">
                    <span className="font-medium">{c.name}</span>
                    <span className="ml-2 text-xs text-zinc-500">{VEHICLE_LABEL[c.vehicle]}</span>
                  </span>
                  <span className={`text-xs ${c.status === 'available' ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {c.call?.status === 'accepted'
                      ? 'Aceitou a chamada'
                      : c.presence === 'in_store'
                        ? `Na loja · ${c.queuePosition}º da fila`
                        : c.presence === 'returning'
                          ? 'Voltando'
                          : c.status === 'available'
                            ? 'Livre'
                            : `Em rota (${c.routes.reduce((n, r) => n + r.orders.filter((o) => !o.deliveredAt).length, 0)})`}
                  </span>
                </Option>
              ))}
              <Option checked={courierId === NO_COURIER} onSelect={() => setCourierId(NO_COURIER)}>
                <span className="flex-1 text-zinc-600">Sem entregador definido (motoboy de aplicativo, terceiro…)</span>
              </Option>
            </div>
          </section>

          {mode === 'complete' && (
            <p className="-mt-2 rounded-lg bg-zinc-100 px-3 py-2 text-xs text-zinc-600">
              Este pedido não passou pelo despacho. Informe quem entregou para a entrega entrar no acerto do entregador.
            </p>
          )}
          {mode !== 'assign' && others.length > 0 && (
            <section>
              <h3 className="mb-2 font-medium">{mode === 'complete' ? 'Entregou junto' : 'Levar junto na mesma rota'}</h3>
              <div className="flex flex-col gap-2">
                {others.map((o) => (
                  <label key={o.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-zinc-200 px-3 py-2 hover:bg-zinc-50">
                    <input
                      type="checkbox"
                      checked={sequence.includes(o.id)}
                      onChange={(e) => toggle(o.id, e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand-primary)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">#{o.number}</span> {o.customerName}
                      <span className="block truncate text-xs text-zinc-500">
                        {o.deliveryAddress?.neighborhood} · {o.deliveryAddress?.street}, {o.deliveryAddress?.number}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-xs text-zinc-500">
                      {STATUS_LABEL[o.status]}
                      <span className="block">{formatBRL(o.totalCents)}</span>
                    </span>
                  </label>
                ))}
              </div>
            </section>
          )}

          {mode === 'dispatch' && count > 1 && (
            <section>
              <h3 className="mb-1 flex items-center gap-2 font-medium">
                <RouteIcon aria-hidden className="h-4 w-4 text-zinc-700" />
                Ordem das entregas
              </h3>
              <p className="mb-2 text-xs text-zinc-500">
                {planning
                  ? 'Localizando os endereços e calculando o caminho mais curto…'
                  : plan
                    ? plan.manual
                      ? 'Ordem ajustada à mão.'
                      : `Caminho mais curto saindo da loja: cerca de ${plan.roundTripKm.toLocaleString('pt-BR')} km ida e volta${plan.originalRoundTripKm - plan.roundTripKm >= 0.5 ? ` (${(plan.originalRoundTripKm - plan.roundTripKm).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km a menos)` : ''}.`
                    : 'Na ordem em que foram marcados.'}
              </p>
              <ol className="flex flex-col divide-y divide-zinc-100 rounded-xl border border-zinc-200">
                {sequence.map((id, i) => {
                  const o = byId.get(id);
                  const info = plan?.stops.get(id);
                  const noPoint = info && info.lat == null;
                  return (
                    <li key={id} className="flex items-center gap-2 px-3 py-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold text-white">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">#{o?.number}</span> {o?.customerName}
                        <span className="block truncate text-xs text-zinc-500">
                          {o?.deliveryAddress?.street}, {o?.deliveryAddress?.number} · {o?.deliveryAddress?.neighborhood}
                        </span>
                        {(noPoint || (info?.locationSource && SOURCE_LABEL[info.locationSource])) && (
                          <span className={`text-xs ${noPoint ? 'text-red-600' : 'text-amber-700'}`}>
                            {noPoint ? 'endereço não achado no mapa (vai no fim)' : SOURCE_LABEL[info!.locationSource!]}
                            {' · '}
                            <button type="button" className="underline" onClick={() => fixLocation(id)}>
                              ajustar
                            </button>
                          </span>
                        )}
                      </span>
                      <span className="flex shrink-0 flex-col">
                        <button type="button" aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)} className="px-1 text-zinc-500 hover:text-zinc-900 disabled:opacity-30">
                          ▲
                        </button>
                        <button type="button" aria-label="Descer" disabled={i === sequence.length - 1} onClick={() => move(i, 1)} className="px-1 text-zinc-500 hover:text-zinc-900 disabled:opacity-30">
                          ▼
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ol>
              {plan?.manual && (
                <button type="button" className="mt-2 text-xs text-zinc-600 underline" onClick={() => optimize(sequence)}>
                  Voltar para a ordem mais curta
                </button>
              )}
              <Alert>{planError}</Alert>
            </section>
          )}
          <Alert>{error}</Alert>
        </div>
      )}
    </Modal>
  );
}

function Option({ checked, onSelect, children }: { checked: boolean; onSelect: () => void; children: React.ReactNode }) {
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 ${checked ? 'border-brand bg-brand/5' : 'border-zinc-200 hover:bg-zinc-50'}`}>
      <input type="radio" name="courier" checked={checked} onChange={onSelect} className="h-4 w-4 accent-[var(--brand-primary)]" />
      {children}
    </label>
  );
}

/** WhatsApp do entregador com o link da rota (paradas na ordem, navegação e "Entreguei"). */
export function routeWhatsAppUrl(phone: string, courierName: string, url: string, stops: number) {
  const d = phone.replace(/\D/g, '');
  const text = `Olá, ${courierName.split(' ')[0]}! Sua rota com ${stops} ${stops === 1 ? 'entrega' : 'entregas'}, na ordem:\n${url}\n\nNo link tem o endereço, o valor a cobrar e o botão "Entreguei" de cada pedido.`;
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}?text=${encodeURIComponent(text)}`;
}

export function SendRouteModal({
  deliveryId,
  courier,
  stops,
  onClose,
  title = 'Pedidos despachados',
  message,
}: {
  deliveryId: string;
  courier: { name: string; phone: string } | null;
  stops: number;
  onClose: () => void;
  title?: string;
  message?: string;
}) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getRouteLink(deliveryId).then(setUrl, (e) => setError(e.message));
  }, [deliveryId]);

  return (
    <Modal title={title} onClose={onClose} footer={<Button onClick={onClose}>Fechar</Button>}>
      <div className="flex flex-col gap-3 text-sm">
        <Alert kind="success">
          {message ?? (
            <>
              {stops} {stops === 1 ? 'pedido saiu' : 'pedidos saíram'}
              {courier ? ` com ${courier.name}` : ''}. Imprima a rota com a ordem das entregas{courier ? ' ou mande para o celular dele' : ''}.
            </>
          )}
        </Alert>
        <Alert>{error}</Alert>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => printRoute(deliveryId)}>
            <Printer aria-hidden className="h-4 w-4" />
            Imprimir rota
          </Button>
          {courier && (
            <a
              href={url ? routeWhatsAppUrl(courier.phone, courier.name, url, stops) : undefined}
              target="_blank"
              rel="noreferrer"
              aria-disabled={!url}
              className={`inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700 ${url ? '' : 'pointer-events-none opacity-50'}`}
            >
              <MessageCircle aria-hidden className="h-4 w-4" />
              Enviar pelo WhatsApp
            </a>
          )}
          <Button variant="ghost" disabled={!url} onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true))}>
            {copied ? 'Copiado!' : 'Copiar link'}
          </Button>
          {url && (
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center px-2 text-zinc-600 underline">
              Ver a página da rota
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}
