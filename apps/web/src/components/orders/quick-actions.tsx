'use client';

import { Check, CircleCheckBig, CircleDollarSign, UtensilsCrossed } from 'lucide-react';
import { Helmet } from '@/components/icons';
import { useCan, useMayMove } from '@/lib/permissions';
import { ALLOWED, NEXT, isEmptyTable, mayAddItems, type BoardOrder } from '@/lib/orders';

/**
 * Atalhos do pedido no quadro e no plugin do WhatsApp, sem abrir o pedido:
 * somar itens e finalizar em ícones; a próxima etapa (aceitar, despachar…) no botão com nome.
 */
export function QuickActions({
  order,
  busy,
  onAdd,
  onAdvance,
  onFinish,
}: {
  order: BoardOrder;
  busy?: boolean;
  onAdd: () => void;
  onAdvance: () => void;
  onFinish: () => void;
}) {
  const cashier = useCan()('orders.manage');
  const mayMove = useMayMove();
  const step = isEmptyTable(order) ? undefined : NEXT[order.status];
  const next = step && mayMove(order, step.to) ? step : undefined;
  const add = mayAddItems(order, cashier);
  // pedido novo ainda precisa ser aceito; na última etapa o botão com nome já finaliza
  const finish = order.status === 'preparing' && ALLOWED.preparing.includes('completed') && mayMove(order, 'completed');
  if (!next && !add && !finish) return null;
  const Icon = next?.to === 'dispatch' && order.type === 'delivery' ? Helmet : next?.to === 'completed' ? (order.type === 'dine_in' && !order.isPaid ? CircleDollarSign : CircleCheckBig) : Check;
  // o desenho diz o que vai acontecer: cifrão quando ainda falta receber, visto quando já está pago
  const Finish = order.isPaid ? CircleCheckBig : CircleDollarSign;
  const finishLabel = `${order.isPaid ? 'Finalizar' : 'Receber e finalizar'}${order.type === 'dine_in' ? ' a conta' : ' o pedido'}`;
  const tip = 'pointer-events-none absolute bottom-full left-0 z-20 mb-1 hidden whitespace-nowrap rounded-md bg-zinc-900 px-2 py-1 text-xs font-medium text-white group-hover/tip:block group-focus-visible/tip:block';
  const icon = 'group/tip flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-zinc-800 ring-1 ring-zinc-300 hover:ring-zinc-600 disabled:opacity-50';
  return (
    <div className="relative flex items-center gap-1.5">
      {add && (
        <button type="button" onClick={onAdd} disabled={busy} className={icon} aria-label={`Adicionar produtos no pedido ${order.number}`}>
          <UtensilsCrossed aria-hidden strokeWidth={2} className="h-4 w-4" />
          <span aria-hidden className={tip}>Adicionar produtos</span>
        </button>
      )}
      {finish && (
        <button
          type="button"
          onClick={onFinish}
          disabled={busy}
          className={icon}
          aria-label={`${finishLabel}: ${order.number}`}
        >
          <Finish aria-hidden strokeWidth={2} className="h-4 w-4" />
          <span aria-hidden className={tip}>{finishLabel}</span>
        </button>
      )}
      {next && (
        <button
          type="button"
          onClick={onAdvance}
          disabled={busy}
          className="flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand px-2 text-xs font-semibold text-brand-contrast hover:opacity-90 disabled:opacity-50"
        >
          <Icon aria-hidden strokeWidth={2} className={`shrink-0 ${Icon === Helmet ? 'h-5 w-5' : 'h-4 w-4'}`} />
          <span className="truncate">{next.label(order)}</span>
        </button>
      )}
    </div>
  );
}
