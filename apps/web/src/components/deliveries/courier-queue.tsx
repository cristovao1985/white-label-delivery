'use client';

import { useState } from 'react';
import { Bell, Motorbike, MapPin, MessageCircle } from '@/components/icons';
import { Alert, Badge, Button, Card, Modal } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import type { CourierNow, CouriersNow, ReadyOrder } from '@/lib/deliveries';
import { minutesSince } from '@/lib/orders';
import { whatsappLink } from '@/lib/whatsapp';

const first = (name: string) => name.split(' ')[0];

/** "Chamando 0:42", "Vindo buscar", ou nada. */
export function CallBadge({ call, now }: { call: CourierNow['call']; now: number }) {
  if (!call) return null;
  if (call.status === 'accepted') return <Badge tone="emerald">Aceitou: vindo buscar</Badge>;
  const left = Math.max(0, Math.ceil((+new Date(call.expiresAt) - now) / 1000));
  return <Badge tone="amber">Chamando… {left}s</Badge>;
}

/** Texto da situação para o card do entregador. */
export function presenceLabel(c: CourierNow, now: number) {
  switch (c.presence) {
    case 'in_store':
      return `Na loja · ${c.queuePosition}º da fila`;
    case 'returning':
      return `Voltando · entregou há ${minutesSince(c.lastDeliveredAt!, now)} min`;
    case 'other_store':
      return 'Na fila de outra loja';
    case 'away':
      return 'Fora da loja';
    default:
      return 'Em rota';
  }
}

/**
 * Fila na loja (ordem de chegada) e chamada pelo app.
 * "Chamar o próximo" vai para o primeiro da fila; sem resposta em 1 minuto ou recusa, passa para o seguinte.
 */
export function QueueCard({ storeId, data, now, onChanged }: { storeId: string; data: CouriersNow; now: number; onChanged: () => void }) {
  const [calling, setCalling] = useState<CourierNow | 'next' | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const inStore = data.couriers.filter((c) => c.presence === 'in_store').sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
  const returning = data.couriers.filter((c) => c.presence === 'returning');
  const away = data.couriers.filter((c) => c.presence === 'away' || c.presence === 'other_store');
  const nextUp = inStore.find((c) => c.hasApp && !c.call);

  async function act(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError('');
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  const arrive = (c: CourierNow) => act(`arrive-${c.id}`, () => api(`/stores/${storeId}/courier-queue/${c.id}`, { method: 'POST', notify: false }));
  const remove = (c: CourierNow) => act(`leave-${c.id}`, () => api(`/stores/${storeId}/courier-queue/${c.id}`, { method: 'DELETE', notify: false }));
  const cancel = (c: CourierNow) => act(`cancel-${c.id}`, () => api(`/courier-calls/${c.call!.id}/cancel`, { method: 'POST', notify: false }));

  /** Ações de cada linha: chamar (se tem app), WhatsApp, marcar chegada ou tirar da fila. */
  function actions(c: CourierNow) {
    const wa = whatsappLink(c.phone);
    return (
      <span className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
        <CallBadge call={c.call} now={now} />
        {c.call ? (
          <Button variant="ghost" className="px-2 py-1 text-xs" disabled={!!busy} onClick={() => cancel(c)}>
            Cancelar chamada
          </Button>
        ) : (
          c.hasApp && (
            <Button variant="ghost" className="px-2 py-1 text-xs ring-1 ring-zinc-300" disabled={!!busy} onClick={() => setCalling(c)}>
              <Bell aria-hidden className="h-3.5 w-3.5" />
              Chamar
            </Button>
          )
        )}
        {wa && (
          <a href={wa} target="_blank" rel="noreferrer" className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-100" aria-label={`WhatsApp de ${c.name}`} title="WhatsApp">
            <MessageCircle aria-hidden className="h-4 w-4" />
          </a>
        )}
        {c.presence === 'in_store' ? (
          <Button variant="ghost" className="px-2 py-1 text-xs text-zinc-500" disabled={!!busy} onClick={() => remove(c)}>
            Tirar da fila
          </Button>
        ) : (
          <Button variant="ghost" className="px-2 py-1 text-xs ring-1 ring-zinc-300" disabled={!!busy} onClick={() => arrive(c)}>
            <MapPin aria-hidden className="h-3.5 w-3.5" />
            Marcar chegada
          </Button>
        )}
      </span>
    );
  }

  return (
    <Card
      title="Fila na loja"
      actions={
        <Button disabled={!nextUp || !!busy} onClick={() => setCalling('next')} title={nextUp ? `Chama ${nextUp.name}` : 'Ninguém com o app esperando na fila'}>
          <Bell aria-hidden className="h-4 w-4" />
          Chamar o próximo
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {data.missedCall && !data.couriers.some((c) => c.call) && (
          <Alert>
            Ninguém aceitou a última chamada ({data.missedCall.tried} {data.missedCall.tried === 1 ? 'entregador chamado' : 'entregadores chamados'}). Chame quem está voltando ou fale pelo
            WhatsApp.
          </Alert>
        )}
        <Alert>{error}</Alert>
        {!inStore.length ? (
          <p className="text-sm text-zinc-500">
            Ninguém na loja agora. O entregador entra na fila tocando em <strong>Cheguei na loja</strong> no app, ou você marca a chegada aqui.
          </p>
        ) : (
          <ol className="flex flex-col divide-y divide-zinc-100">
            {inStore.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-sm font-bold text-white">{c.queuePosition}</span>
                <span className="min-w-0">
                  <span className="block font-medium">{c.name}</span>
                  <span className="block text-xs text-zinc-500">
                    chegou há {minutesSince(c.arrivedAt!, now)} min{c.arrivedBy === 'panel' ? ' · marcado na loja' : ''}
                    {!c.hasApp ? ' · sem o app (chame pelo WhatsApp)' : ''}
                  </span>
                </span>
                {actions(c)}
              </li>
            ))}
          </ol>
        )}

        {!!returning.length && (
          <div className="flex flex-col gap-1">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Voltando para a loja</h3>
            {returning.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 py-1">
                <Motorbike aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-500" />
                <span className="min-w-0">
                  <span className="font-medium">{c.name}</span>
                  <span className="ml-2 text-xs text-zinc-500">última entrega há {minutesSince(c.lastDeliveredAt!, now)} min</span>
                </span>
                {actions(c)}
              </div>
            ))}
          </div>
        )}

        {!!away.length && (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-zinc-500">Fora da loja ({away.length})</summary>
            <div className="mt-1 flex flex-col">
              {away.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center gap-2 py-1">
                  <span className="font-medium">{c.name}</span>
                  {c.presence === 'other_store' && <span className="text-xs text-zinc-500">na fila de outra loja</span>}
                  {actions(c)}
                </div>
              ))}
            </div>
          </details>
        )}
      </div>

      {calling && (
        <CallModal
          storeId={storeId}
          courier={calling === 'next' ? null : calling}
          nextName={nextUp?.name ?? null}
          orders={data.readyOrders ?? []}
          onClose={() => setCalling(null)}
          onDone={() => {
            setCalling(null);
            onChanged();
          }}
        />
      )}
    </Card>
  );
}

/** Escolhe os pedidos que ele vai levar (aparecem na chamada: quantos, bairros e quanto ganha). */
function CallModal({
  storeId,
  courier,
  nextName,
  orders,
  onClose,
  onDone,
}: {
  storeId: string;
  courier: CourierNow | null;
  nextName: string | null;
  orders: ReadyOrder[];
  onClose: () => void;
  onDone: () => void;
}) {
  // prontos (em "Entrega" sem entregador) já vêm marcados
  const [picked, setPicked] = useState<Set<string>>(() => new Set(orders.filter((o) => o.status === 'dispatch').map((o) => o.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const who = courier ? first(courier.name) : nextName ? `${first(nextName)} (1º da fila)` : 'o primeiro da fila';

  async function send() {
    setBusy(true);
    setError('');
    try {
      await api(`/stores/${storeId}/courier-calls`, { method: 'POST', json: { courierId: courier?.id, orderIds: [...picked] }, notify: false });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Chamar ${who}`}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Voltar
          </Button>
          <Button onClick={send} disabled={busy}>
            <Bell aria-hidden className="h-4 w-4" />
            {busy ? 'Chamando…' : 'Chamar'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-zinc-600">
          O entregador recebe o aviso no celular e tem <strong>1 minuto</strong> para aceitar.
          {!courier && ' Se recusar ou não responder, a chamada passa para o próximo da fila.'}
        </p>
        {orders.length ? (
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 font-medium">Pedidos que ele vai levar (opcional)</legend>
            {orders.map((o) => (
              <label key={o.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-zinc-50">
                <input
                  type="checkbox"
                  checked={picked.has(o.id)}
                  onChange={(e) =>
                    setPicked((p) => {
                      const n = new Set(p);
                      if (e.target.checked) n.add(o.id);
                      else n.delete(o.id);
                      return n;
                    })
                  }
                />
                <span className="font-medium">#{o.number}</span>
                <span className="min-w-0 flex-1 truncate text-zinc-600">
                  {o.customerName}
                  {o.neighborhood ? ` · ${o.neighborhood}` : ''}
                </span>
                {o.status !== 'dispatch' && <Badge>em preparo</Badge>}
                <span className="text-zinc-500">{formatBRL(o.deliveryFeeCents)}</span>
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="text-zinc-500">Nenhum pedido de entrega esperando entregador agora. Ele recebe só o aviso para vir ao balcão.</p>
        )}
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}
