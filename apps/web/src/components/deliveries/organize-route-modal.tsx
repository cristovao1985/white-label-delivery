'use client';

import { useEffect, useRef, useState } from 'react';
import { Printer } from '@/components/icons';
import { Alert, Button, Modal } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import type { CouriersNow, RouteStop } from '@/lib/deliveries';
import type { RoutePlan } from '@/lib/routes';
import { SendRouteModal } from './dispatch-modal';
import { printRoute } from './print-route';

/**
 * Organizar a rota do entregador: todas as entregas que ele ainda tem (de todas as saídas),
 * numa rota só, na ordem que a loja escolher (ou a mais curta). Depois imprime ou manda pelo WhatsApp.
 */
export function OrganizeRouteModal({
  storeId,
  courierId,
  deliveryId,
  autoOptimize = false,
  intro,
  onClose,
  onSaved,
}: {
  storeId: string;
  /** entregador (junta todas as saídas abertas dele); null = rota sem entregador definido (`deliveryId`) */
  courierId: string | null;
  deliveryId?: string;
  /** já abre com a ordem mais curta (ex.: logo depois de despachar mais pedidos) */
  autoOptimize?: boolean;
  intro?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [loaded, setLoaded] = useState<{ target: string; courier: { name: string; phone: string } | null; stops: RouteStop[]; trips: number } | null>(null);
  const [sequence, setSequence] = useState<string[]>([]);
  const [plan, setPlan] = useState<{ km: number; manual: boolean } | null>(null);
  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const req = useRef(0);

  async function optimize(ids: string[]) {
    if (ids.length < 2) return;
    const n = ++req.current;
    setPlanning(true);
    setError('');
    try {
      const p = await api<RoutePlan>(`/stores/${storeId}/route-plan`, { method: 'POST', json: { orderIds: ids }, notify: false });
      if (n !== req.current) return;
      setSequence(p.stops.map((s) => s.orderId));
      setPlan({ km: p.roundTripKm, manual: false });
    } catch (e) {
      if (n === req.current) setError((e as Error).message);
    } finally {
      if (n === req.current) setPlanning(false);
    }
  }

  useEffect(() => {
    let alive = true;
    api<CouriersNow>(`/stores/${storeId}/couriers/now`)
      .then((d) => {
        if (!alive) return;
        const courier = courierId ? d.couriers.find((c) => c.id === courierId) : null;
        const routes = courierId ? (courier?.routes ?? []) : d.unassignedRoutes.filter((r) => r.deliveryId === deliveryId);
        if (!routes.length) return setError('Este entregador não tem entregas em andamento.');
        const stops = routes.flatMap((r) => r.orders.filter((o) => !o.deliveredAt));
        if (!stops.length) return setError('Todas as entregas desta rota já foram feitas.');
        // junta na saída mais antiga (as outras são absorvidas por ela)
        setLoaded({ target: routes[0].deliveryId, courier: courier ? { name: courier.name, phone: courier.phone } : null, stops, trips: routes.length });
        const ids = stops.map((s) => s.orderId);
        setSequence(ids);
        if (autoOptimize) optimize(ids);
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carrega uma vez ao abrir
  }, [storeId, courierId, deliveryId]);

  function move(i: number, j: number) {
    if (j < 0 || j >= sequence.length || i === j) return;
    const next = [...sequence];
    const [x] = next.splice(i, 1);
    next.splice(j, 0, x);
    setSequence(next);
    setPlan((p) => (p ? { ...p, manual: true } : { km: 0, manual: true }));
  }

  async function save(print: boolean) {
    if (!loaded) return;
    setSaving(true);
    setError('');
    const saving = api<{ deliveryId: string }>(`/deliveries/${loaded.target}/stops`, { method: 'PUT', json: { orderIds: sequence } }).then((r) => r.deliveryId);
    // a janela de impressão abre já no clique (senão o navegador bloqueia) e espera salvar
    if (print) printRoute(saving);
    try {
      setSaved(await saving);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  if (saved && loaded) {
    return (
      <SendRouteModal
        deliveryId={saved}
        courier={loaded.courier}
        stops={sequence.length}
        title="Rota organizada"
        message={`Ordem salva: ${sequence.length} ${sequence.length === 1 ? 'entrega' : 'entregas'}${loaded.courier ? ` de ${loaded.courier.name}` : ''}${loaded.trips > 1 ? ', juntas numa rota só' : ''}. Imprima ou mande a rota.`}
        onClose={onSaved}
      />
    );
  }

  const byId = new Map(loaded?.stops.map((s) => [s.orderId, s]));

  return (
    <Modal
      title={loaded?.courier ? `Rota de ${loaded.courier.name}` : 'Organizar rota'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="ghost" onClick={() => save(false)} disabled={!loaded || saving || planning}>
            Salvar ordem
          </Button>
          <Button onClick={() => save(true)} disabled={!loaded || saving || planning}>
            <Printer aria-hidden className="h-4 w-4" />
            {saving ? 'Salvando…' : 'Salvar e imprimir'}
          </Button>
        </>
      }
    >
      {!loaded ? (
        error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando…</p>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          {intro && <p className="rounded-lg bg-zinc-100 px-3 py-2 text-zinc-700">{intro}</p>}
          {loaded.trips > 1 && !intro && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
              Ele está com {loaded.trips} saídas. Ao salvar, as {sequence.length} entregas viram uma rota só, na ordem abaixo.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-zinc-500">
              {planning
                ? 'Localizando os endereços e calculando o caminho mais curto…'
                : plan && !plan.manual
                  ? `Caminho mais curto saindo da loja: cerca de ${plan.km.toLocaleString('pt-BR')} km ida e volta.`
                  : 'Use as setas para definir quem recebe primeiro.'}
            </p>
            {sequence.length > 1 && (
              <Button variant="ghost" onClick={() => optimize(sequence)} disabled={planning}>
                Ordem mais curta
              </Button>
            )}
          </div>
          <ol className="flex flex-col divide-y divide-zinc-100 rounded-xl border border-zinc-200">
            {sequence.map((id, i) => {
              const s = byId.get(id)!;
              return (
                <li key={id} className="flex items-center gap-3 px-3 py-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-sm font-semibold text-white">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">#{s.number}</span> {s.customerName}
                    <span className="block truncate text-xs text-zinc-500">
                      {s.deliveryAddress ? `${s.deliveryAddress.street}, ${s.deliveryAddress.number} · ${s.deliveryAddress.neighborhood}` : ''}
                    </span>
                    <span className="text-xs text-zinc-600">{s.isPaid ? 'Já pago' : `Cobrar ${formatBRL(s.totalCents)}`}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    {i > 0 && (
                      <button type="button" onClick={() => move(i, 0)} className="rounded-md border border-zinc-200 px-1.5 py-0.5 text-xs text-zinc-600 hover:bg-zinc-50" title="Entregar primeiro">
                        1º
                      </button>
                    )}
                    <span className="flex flex-col">
                      <button type="button" aria-label="Subir" disabled={i === 0} onClick={() => move(i, i - 1)} className="px-1 text-zinc-500 hover:text-zinc-900 disabled:opacity-30">
                        ▲
                      </button>
                      <button type="button" aria-label="Descer" disabled={i === sequence.length - 1} onClick={() => move(i, i + 1)} className="px-1 text-zinc-500 hover:text-zinc-900 disabled:opacity-30">
                        ▼
                      </button>
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
          <Alert>{error}</Alert>
        </div>
      )}
    </Modal>
  );
}
