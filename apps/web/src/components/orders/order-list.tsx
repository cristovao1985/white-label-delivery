'use client';

import type { ReactNode } from 'react';
import { OrderTypeIcon, TriangleAlert } from '@/components/icons';
import { formatBRL } from '@/lib/api';
import { useMayMove } from '@/lib/permissions';
import { CHANNEL, COLUMNS, NEXT, paymentName, STATUS_LABEL, TYPE_LABEL, clock, minutesSince, scheduleLabel, type BoardOrder, type OrderStatus } from '@/lib/orders';
import { ChannelIcon } from './channel-icon';

/** Cor fixa de cada status (não segue a marca da loja, para nunca ficarem parecidas). */
const COLOR: Record<OrderStatus, { row: string; tag: string }> = {
  placed: { row: 'border-blue-500 bg-blue-50', tag: 'bg-blue-600 text-white' },
  preparing: { row: 'border-amber-500 bg-amber-50', tag: 'bg-amber-400 text-amber-950' },
  dispatch: { row: 'border-violet-500 bg-violet-50', tag: 'bg-violet-600 text-white' },
  completed: { row: 'border-emerald-500 bg-emerald-50', tag: 'bg-emerald-700 text-white' },
  cancelled: { row: 'border-red-500 bg-red-50', tag: 'bg-red-700 text-white' },
};

/** Linha de liga e desliga do card do plugin. */
export function SwitchRow({ icon, label, note, checked, disabled, onChange }: { icon: ReactNode; label: string; note?: string; checked: boolean; disabled?: boolean; onChange: () => void }) {
  return (
    <label className={`flex items-center gap-2.5 px-3 py-2 text-sm ${disabled ? '' : 'cursor-pointer'}`}>
      <span className="text-zinc-500">{icon}</span>
      <span className="min-w-0 flex-1">
        {label}
        {note && <span className="block text-xs text-zinc-500">{note}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={onChange} className="peer sr-only" />
      <span
        aria-hidden
        className="relative h-5 w-9 shrink-0 rounded-full bg-zinc-300 transition after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition peer-checked:bg-emerald-600 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-disabled:opacity-50"
      />
    </label>
  );
}

/** Pedidos em lista, com a cor do status (coluna estreita do plugin do WhatsApp). */
export function OrderList({
  groups,
  now,
  filter,
  onFilter,
  isNew,
  isBusy,
  readOnly,
  onOpen,
  onAdvance,
}: {
  groups: Record<OrderStatus, BoardOrder[]>;
  now: number;
  /** status escolhido; null = todos */
  filter: OrderStatus | null;
  onFilter: (s: OrderStatus | null) => void;
  isNew: (o: BoardOrder) => boolean;
  isBusy: (o: BoardOrder) => boolean;
  readOnly: boolean;
  onOpen: (o: BoardOrder) => void;
  onAdvance: (o: BoardOrder) => void;
}) {
  const mayMove = useMayMove();
  const statuses = COLUMNS.map((c) => c.status);
  // o que precisa de atenção primeiro: novos, em preparo, saindo; depois os finalizados
  const list = (filter ? [filter] : statuses).flatMap((s) => groups[s]);
  return (
    <>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por status">
        {statuses.map((s) => (
          <button
            key={s}
            onClick={() => onFilter(filter === s ? null : s)}
            aria-pressed={filter === s}
            className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${COLOR[s].tag} ${filter && filter !== s ? 'opacity-40' : ''}`}
          >
            {STATUS_LABEL[s]} {groups[s].length}
          </button>
        ))}
      </div>
      {list.length === 0 && <p className="rounded-2xl bg-white p-6 text-center text-sm text-zinc-600 ring-1 ring-zinc-200">Nenhum pedido{filter ? ' neste status' : ''}.</p>}
      <ul className="flex flex-col gap-1.5">
        {list.map((o) => {
          const active = o.status === 'placed' || o.status === 'preparing' || o.status === 'dispatch';
          const late = active && !!o.estimatedDeliveryAt && now > new Date(o.estimatedDeliveryAt).getTime();
          const ahead = !!o.scheduledFor && (o.status === 'placed' || o.status === 'preparing');
          const step = readOnly ? undefined : NEXT[o.status];
          const next = step && mayMove(o, step.to) ? step : undefined;
          return (
            <li
              key={o.id}
              data-status={o.status}
              className={`rounded-lg border-l-[5px] text-sm shadow-sm ${COLOR[o.status].row} ${isNew(o) ? 'animate-pulse' : ''} ${isBusy(o) ? 'opacity-60' : ''}`}
            >
              <button onClick={() => onOpen(o)} className="flex w-full flex-col gap-1 px-2.5 pb-1.5 pt-2 text-left">
                <span className="flex w-full items-center gap-2">
                  <strong>#{o.number}</strong>
                  <ChannelIcon channel={o.channel} title={CHANNEL[o.channel]?.label} />
                  <span className="min-w-0 flex-1 truncate font-medium">{o.customerName}</span>
                  <span className={`shrink-0 text-xs tabular-nums ${late ? 'font-semibold text-red-700' : 'text-zinc-600'}`}>
                    {ahead ? scheduleLabel(o.scheduledFor!, now) : active ? `${minutesSince(o.placedAt, now)} min${late ? ' · atrasado' : ''}` : clock(o.completedAt ?? o.cancelledAt)}
                  </span>
                </span>
                <span className="flex w-full items-center gap-1.5 text-xs text-zinc-700">
                  <OrderTypeIcon type={o.type} className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">
                    {TYPE_LABEL[o.type]}
                    {o.tableLabel && ` ${o.tableLabel}`}
                    {o.deliveryAddress && ` · ${o.deliveryAddress.neighborhood}`}
                    {o.courierName && ` · ${o.courierName}`} · {paymentName(o) || 'a receber'}
                    {o.isPaid && ' · pago'}
                  </span>
                  <strong className="text-sm text-zinc-900">{formatBRL(o.totalCents)}</strong>
                </span>
                {active && o.cancelAskedAt && (
                  <span className="flex items-center gap-1 text-xs font-semibold text-red-800">
                    <TriangleAlert aria-hidden strokeWidth={2} className="h-3.5 w-3.5" />
                    Cliente pediu para cancelar
                  </span>
                )}
              </button>
              <div className="flex items-center justify-between gap-2 px-2.5 pb-2">
                <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${COLOR[o.status].tag}`}>
                  {STATUS_LABEL[o.status]}
                  {o.status === 'preparing' && o.kitchenReadyAt && ' · pronto'}
                </span>
                {next && (
                  <button
                    onClick={() => onAdvance(o)}
                    disabled={isBusy(o)}
                    className="rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-zinc-800 ring-1 ring-zinc-300 hover:ring-zinc-500 disabled:opacity-50"
                  >
                    {next.label(o)} →
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
