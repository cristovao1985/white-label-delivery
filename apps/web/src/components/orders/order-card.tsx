'use client';

import { Helmet, ICON, OrderTypeIcon, StickyNote, TriangleAlert } from '@/components/icons';
import { formatBRL, optionLabel } from '@/lib/api';
import { qtyLabel } from '@/lib/weight';
import { CalendarClock, Gift } from 'lucide-react';
import { ChannelIcon } from './channel-icon';
import { QuickActions } from './quick-actions';
import { billAsked, channelLabel, isEmptyTable, paymentName, TYPE_LABEL, stageOf, namedByTable, clock, minutesSince, scheduleLabel, type BoardOrder } from '@/lib/orders';

export function OrderCard({
  order,
  now,
  isNew,
  compact,
  selected,
  busy,
  readOnly,
  onOpen,
  onAdvance,
  onAdd,
  onFinish,
  onDragStart,
  onDragEnd,
}: {
  order: BoardOrder;
  now: number;
  isNew: boolean;
  compact?: boolean;
  /** aberto no painel ao lado */
  selected?: boolean;
  busy?: boolean;
  /** cozinha: sem arrastar e sem o botão de avançar */
  readOnly?: boolean;
  onOpen: () => void;
  onAdvance: () => void;
  onAdd: () => void;
  onFinish: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}) {
  const elapsed = minutesSince(order.placedAt, now);
  const empty = isEmptyTable(order);
  const active = order.status === 'placed' || order.status === 'preparing' || order.status === 'dispatch';
  const late = active && stageOf(order) !== 'consuming' && order.estimatedDeliveryAt && now > new Date(order.estimatedDeliveryAt).getTime();
  const itemCount = order.items.reduce((n, i) => n + (i.soldByWeight ? 1 : i.quantity), 0);
  // agendado e ainda não começou: mostra o horário marcado no lugar do tempo de espera
  const scheduledAhead = !!order.scheduledFor && (order.status === 'placed' || order.status === 'preparing');

  if (compact) {
    return (
      <button
        draggable={!readOnly && order.status === 'completed'}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={onOpen}
        data-selected={selected || undefined}
        className={`flex w-full items-center gap-2 rounded-lg bg-white px-3 py-2 text-left text-sm shadow-sm ${selected ? 'ring-2 ring-zinc-900' : 'ring-1 ring-zinc-200 hover:ring-zinc-400'}`}
      >
        <ChannelIcon channel={order.channel} size="sm" title={channelLabel(order)} />
        <span className="font-semibold">#{order.number}</span>
        <span className="min-w-0 flex-1 truncate text-zinc-600">{order.customerName}</span>
        <span className="text-xs text-zinc-400">{clock(order.completedAt ?? order.cancelledAt)}</span>
      </button>
    );
  }

  const tableLine = order.tableLabel && !namedByTable(order) ? `Mesa/comanda ${order.tableLabel}` : '';

  return (
    <article
      data-selected={selected || undefined}
      draggable={!busy && !readOnly}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`group flex ${readOnly ? '' : 'cursor-grab active:cursor-grabbing'} flex-col gap-2 rounded-xl bg-white p-3 text-sm low:gap-1.5 low:p-2.5 shadow-sm transition ${
        selected ? 'ring-2 ring-zinc-900' : isNew ? 'animate-pulse ring-2 ring-brand' : late ? 'ring-1 ring-red-300' : 'ring-1 ring-zinc-200'
      } ${busy ? 'opacity-60' : ''}`}
    >
      <button onClick={onOpen} className="@container flex flex-col gap-1.5 text-left low:gap-1">
        {/* a origem é o que se reconhece de longe: ícone grande, com o número e o cliente ao lado */}
        <header className="flex w-full items-center gap-2.5">
          <ChannelIcon channel={order.channel} source={order.source} size="lg" title={channelLabel(order)} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex items-center gap-1.5">
              <span className="text-base font-semibold leading-5">#{order.number}</span>
              <span className="min-w-0 truncate text-[11px] text-zinc-600">
                {channelLabel(order)}
                {order.externalDisplayId ? ` ${order.externalDisplayId}` : ''}
              </span>
              {scheduledAhead ? (
                <span className="ml-auto flex shrink-0 items-center gap-1 rounded-md bg-sky-100 px-1.5 py-0.5 text-xs font-semibold text-sky-900" title={`Feito às ${clock(order.placedAt)}`}>
                  <CalendarClock aria-hidden strokeWidth={2} className="h-3.5 w-3.5" />
                  {scheduleLabel(order.scheduledFor!, now)}
                </span>
              ) : (
                <span className={`ml-auto shrink-0 text-xs tabular-nums ${late ? 'font-semibold text-red-600' : 'text-zinc-500'}`} title={`Feito às ${clock(order.placedAt)}`}>
                  {late && <TriangleAlert aria-hidden strokeWidth={2} className="mr-0.5 inline h-3.5 w-3.5 align-[-2px]" />}
                  {elapsed} min
                </span>
              )}
            </span>
            <span className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium leading-5" title={order.customerName}>{order.customerName}</span>
              <span className="flex shrink-0 items-center gap-1 text-xs text-zinc-600" role="img" aria-label={TYPE_LABEL[order.type]} title={TYPE_LABEL[order.type]}>
                <OrderTypeIcon type={order.type} className="h-3.5 w-3.5 text-zinc-700" />
                {/* card estreito (monitor pequeno): fica só o desenho, para o nome caber */}
                <span className="hidden @[210px]:inline">{TYPE_LABEL[order.type]}</span>
              </span>
            </span>
          </span>
        </header>
        {order.type === 'delivery' && order.deliveryAddress && (
          <span className="truncate text-xs text-zinc-600">
            {order.deliveryAddress.neighborhood} · {order.deliveryAddress.street}, {order.deliveryAddress.number}
          </span>
        )}
        {active && order.cancelAskedAt && (
          <span className="flex w-fit items-center gap-1 rounded-md bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-800">
            <TriangleAlert aria-hidden strokeWidth={2} className="h-3.5 w-3.5" />
            Cliente pediu para cancelar
          </span>
        )}
        {order.status === 'preparing' && order.kitchenReadyAt && (
          <span className="w-fit rounded-md bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">Pronto na cozinha</span>
        )}
        {billAsked(order) && <span className="w-fit rounded-md bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Pediu a conta</span>}
        {order.type === 'dine_in' && (tableLine || order.waiterName) && (
          <div className="text-xs text-zinc-500">
            {tableLine || 'Garçom'}
            {order.waiterName && <>{tableLine ? ' · ' : ': '}{order.waiterName}</>}
          </div>
        )}
        {order.courierName && (
          <div className="flex items-center gap-1 text-xs font-medium text-zinc-700">
            <Helmet aria-hidden strokeWidth={1.75} className={ICON + ' h-3.5 w-3.5'} />
            {order.courierName}
            {order.status === 'dispatch' && order.routeStarted != null && (
              <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${order.routeStarted ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
                {order.routeStarted ? 'em rota' : 'aguardando saída'}
              </span>
            )}
          </div>
        )}
        <ul className="text-xs text-zinc-700">
          {order.items.slice(0, 3).map((i) => (
            <li key={i.id} className="truncate">
              <span className="font-medium">{qtyLabel(i.quantity, i.soldByWeight)}</span> {i.name}
              {i.options.length > 0 && <span className="text-zinc-500"> · {i.options.map(optionLabel).join(', ')}</span>}
            </li>
          ))}
          {order.items.length > 3 && <li className="text-zinc-400">+ {order.items.length - 3} item(ns)</li>}
        </ul>
        {(order.notes || order.items.some((i) => i.notes)) && <div className="flex items-center gap-1 text-xs font-medium text-zinc-700">
            <StickyNote aria-hidden strokeWidth={1.75} className={ICON + ' h-3.5 w-3.5'} />
            Tem observação
          </div>}
        <footer className="flex items-center justify-between text-xs">
          <span className="text-zinc-500">
            {empty ? 'Aguardando o primeiro pedido' : <>{itemCount} item(ns) · {paymentName(order) || '—'}</>}
            {order.isPaid && <span className="ml-1 font-medium text-emerald-700">· pago</span>}
            {!!order.pointsUsed && order.discountCents > 0 && (
              <span className="ml-1 inline-flex items-center gap-0.5 font-medium text-zinc-700" title={`Trocou ${order.pointsUsed} pontos por ${order.pointsReward}`}>
                · <Gift aria-hidden strokeWidth={1.75} className="h-3 w-3" /> pontos
              </span>
            )}
            {order.loyaltyReward && (
              <span className="ml-1 inline-flex items-center gap-0.5 font-medium text-zinc-700" title="Usou o prêmio do cartão fidelidade">
                · <Gift aria-hidden strokeWidth={1.75} className="h-3 w-3" /> fidelidade
              </span>
            )}
          </span>
          {!empty && <span className="font-semibold">{formatBRL(order.totalCents)}</span>}
        </footer>
      </button>
      {!readOnly && <QuickActions order={order} busy={busy} onAdd={onAdd} onAdvance={onAdvance} onFinish={onFinish} />}
    </article>
  );
}
