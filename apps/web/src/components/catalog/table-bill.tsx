'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { auth, formatBRL, optionLabel } from '@/lib/api';
import type { PublicBranding, PublicOrder } from '@/lib/catalog';
import { WAITER_APP_PATH } from '@/lib/waiter-app';
import { qtyLabel } from '@/lib/weight';
import { ReviewCard } from './review-card';

/** A conta da mesa, aberta pelo QR da comanda impressa: o que já foi lançado e o total. */
export function TableBill({
  order,
  tenantKey,
  branding,
  menuHref,
  onReviewed,
}: {
  order: PublicOrder;
  tenantKey: string;
  branding: PublicBranding;
  menuHref: string;
  onReviewed: (r: { rating: number; comment: string | null }) => void;
}) {
  // garçom com o iPhone: a câmera do aparelho abre esta página, e daqui ele vai para a conta
  const staff = useSyncExternalStore(auth.subscribe, () => !!auth.token, () => false);
  const closed = order.status === 'completed' || order.status === 'cancelled';
  const received = order.receivedCents ?? 0;
  const line = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-3 ${strong ? 'text-lg font-semibold' : 'text-zinc-700'}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
      <header className="flex items-center gap-3">
        {branding.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoUrl} alt="" className="h-12 w-12 rounded-xl bg-white object-contain" />
        ) : (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand text-xl font-bold text-brand-contrast">{branding.displayName[0]}</div>
        )}
        <div>
          <div className="font-semibold">{branding.displayName}</div>
          <div className="text-sm text-zinc-600">{order.storeName}</div>
        </div>
      </header>

      <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-zinc-200">
        <h1 className="text-2xl font-semibold">{order.tableLabel ? `Mesa ${order.tableLabel}` : 'Sua conta'}</h1>
        <p className="mt-1 text-zinc-700">
          {closed ? 'Conta encerrada. Obrigado pela visita!' : order.items.length ? 'Esta página se atualiza sozinha.' : 'Sua mesa está aberta. O que você pedir aparece aqui.'}
        </p>
        {order.items.length > 0 && (
          <ul className="mt-4 flex flex-col gap-3 border-t border-zinc-200 pt-4">
            {order.items.map((it, i) => (
              <li key={i} className="flex justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-medium">
                    {qtyLabel(it.quantity, it.soldByWeight)} {it.name}
                  </span>
                  {it.options.map((o, j) => (
                    <div key={j} className="text-sm text-zinc-600">
                      {o.quantity > 1 && `${o.quantity}x `}
                      {optionLabel(o)}
                    </div>
                  ))}
                  {it.notes && <div className="text-sm text-zinc-600">{it.notes}</div>}
                </div>
                <span className="shrink-0 tabular-nums">{formatBRL(it.totalCents)}</span>
              </li>
            ))}
          </ul>
        )}
        {order.items.length > 0 && (
          <dl className="mt-4 flex flex-col gap-1 border-t border-zinc-200 pt-4">
            {order.totalCents !== order.subtotalCents && line('Subtotal', formatBRL(order.subtotalCents))}
            {!!order.serviceFeeCents && line('Taxa de serviço', formatBRL(order.serviceFeeCents))}
            {!!order.extraFeeCents && line('Taxa extra', formatBRL(order.extraFeeCents))}
            {order.discountCents > 0 && line('Desconto', `− ${formatBRL(order.discountCents)}`)}
            {line('Total', formatBRL(order.totalCents), true)}
            {received > 0 && line('Já pago', formatBRL(received))}
            {received > 0 && received < order.totalCents && line('Falta pagar', formatBRL(order.totalCents - received), true)}
            {(order.people ?? 0) > 1 && received === 0 && <p className="text-sm text-zinc-600">{`${order.people} pessoas, ${formatBRL(Math.ceil(order.totalCents / order.people!))} para cada`}</p>}
          </dl>
        )}
      </section>

      {!closed && <p className="text-center text-sm text-zinc-600">Para pedir mais ou fechar a conta, chame o atendente. Guarde a comanda: ela é lida no caixa.</p>}
      {order.status === 'completed' && (order.review || order.canReview) && <ReviewCard tenantKey={tenantKey} orderId={order.id} review={order.review ?? null} onSaved={onReviewed} />}
      <a href={menuHref} className="rounded-xl border border-zinc-300 bg-white py-3 text-center font-medium">
        Ver o cardápio
      </a>
      {staff && !closed && (
        <Link href={`${WAITER_APP_PATH}?pedido=${order.id}`} className="py-2 text-center text-sm font-medium text-zinc-800 underline underline-offset-2">
          Sou da equipe: lançar itens nesta conta
        </Link>
      )}
    </div>
  );
}
