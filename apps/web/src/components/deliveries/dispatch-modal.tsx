'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, Button, Modal } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import { VEHICLE_LABEL, type CouriersNow } from '@/lib/deliveries';
import { STATUS_LABEL, type BoardOrder } from '@/lib/orders';

const NO_COURIER = 'none';

/**
 * "Quem vai levar?": escolhe o entregador e, opcionalmente, junta outros pedidos
 * de entrega na mesma rota. Os pedidos vão para a coluna "Entrega".
 */
export type DispatchMode = 'dispatch' | 'complete' | 'assign';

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
  const [extra, setExtra] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<CouriersNow>(`/stores/${storeId}/couriers/now`)
      .then((d) => {
        setData(d);
        // corrigir: começa no entregador atual; senão, sugere o primeiro livre
        const current = mode === 'assign' ? d.couriers.find((c) => c.name === order.courierName) : undefined;
        setCourierId(current?.id ?? d.couriers.find((c) => c.status === 'available')?.id ?? d.couriers[0]?.id ?? NO_COURIER);
      })
      .catch((e) => setError(e.message));
  }, [storeId, mode, order.courierName]);

  async function dispatch() {
    setSaving(true);
    setError('');
    try {
      const chosen = courierId === NO_COURIER ? null : courierId;
      if (mode === 'assign') {
        await api(`/orders/${order.id}/courier`, { method: 'PUT', json: { courierId: chosen } });
      } else {
        await api(`/stores/${storeId}/deliveries`, {
          method: 'POST',
          json: { courierId: chosen, orderIds: [order.id, ...extra], ...(mode === 'complete' ? { complete: true } : {}) },
        });
      }
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  const count = 1 + extra.length;

  return (
    <Modal
      title={mode === 'dispatch' ? `Quem vai levar o #${order.number}?` : mode === 'complete' ? `Quem entregou o #${order.number}?` : `Entregador do #${order.number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={dispatch} disabled={saving || !data || !courierId}>
            {saving
              ? 'Salvando…'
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
                    {c.status === 'available' ? 'Livre' : `Em rota (${c.routes.reduce((n, r) => n + r.orders.filter((o) => !o.deliveredAt).length, 0)})`}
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
          {mode !== 'assign' && candidates.length > 0 && (
            <section>
              <h3 className="mb-2 font-medium">{mode === 'complete' ? 'Entregou junto' : 'Levar junto na mesma rota'}</h3>
              <div className="flex flex-col gap-2">
                {candidates.map((o) => (
                  <label key={o.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-zinc-200 px-3 py-2 hover:bg-zinc-50">
                    <input
                      type="checkbox"
                      checked={extra.includes(o.id)}
                      onChange={(e) => setExtra((x) => (e.target.checked ? [...x, o.id] : x.filter((y) => y !== o.id)))}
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
