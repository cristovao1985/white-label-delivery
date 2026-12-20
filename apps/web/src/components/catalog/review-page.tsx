'use client';

import { useState } from 'react';
import type { PublicBranding, ReviewableOrder } from '@/lib/catalog';
import { qtyLabel } from '@/lib/weight';
import { ReviewCard } from './review-card';

const SHOWN = 6;

/** Avaliação de um pedido: só o que ajuda a lembrar dele, sem nome, endereço nem valores. */
export function ReviewPage({ initial, tenantKey, branding, base }: { initial: ReviewableOrder; tenantKey: string; branding: PublicBranding; base: string }) {
  const [order, setOrder] = useState(initial);
  const rest = order.items.length - SHOWN;
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-8">
      <header className="flex flex-col items-center gap-2 text-center">
        {branding.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoUrl} alt="" className="h-20 w-20 rounded-2xl bg-white object-contain shadow-sm ring-1 ring-zinc-200" />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-brand text-3xl font-bold text-brand-contrast">{branding.displayName[0]}</div>
        )}
        <div>
          <p className="text-lg font-semibold">{branding.displayName}</p>
          {order.storeName !== branding.displayName && <p className="text-sm text-zinc-500">{order.storeName}</p>}
        </div>
      </header>

      <section className="rounded-2xl bg-white p-5 text-sm shadow-sm ring-1 ring-zinc-200">
        <h1 className="flex justify-between gap-3 text-base font-semibold">
          Pedido #{order.number}
          <span className="text-sm font-normal text-zinc-500">{new Date(order.placedAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })}</span>
        </h1>
        <ul className="mt-2 flex flex-col gap-1 text-zinc-700">
          {order.items.slice(0, SHOWN).map((i, n) => (
            <li key={n}>
              {qtyLabel(i.quantity, i.soldByWeight)} {i.name}
            </li>
          ))}
          {rest > 0 && <li className="text-zinc-500">e mais {rest === 1 ? '1 item' : `${rest} itens`}</li>}
        </ul>
      </section>

      {order.review || order.canReview ? (
        <ReviewCard tenantKey={tenantKey} orderId={order.id} review={order.review} onSaved={(review) => setOrder((o) => ({ ...o, review, canReview: false }))} />
      ) : (
        <p className="rounded-2xl bg-white p-5 text-center text-sm text-zinc-600 shadow-sm ring-1 ring-zinc-200">
          {order.status === 'completed'
            ? 'O prazo para avaliar este pedido já acabou. Obrigado!'
            : order.status === 'cancelled'
              ? 'Este pedido foi cancelado e não pode ser avaliado.'
              : 'Seu pedido ainda está em andamento. Volte aqui depois de receber.'}
        </p>
      )}

      <a href={`${base}/${order.storeSlug}`} className="py-2 text-center text-sm font-medium text-zinc-600 hover:underline">
        {order.review ? 'Pedir de novo' : 'Ver o cardápio'}
      </a>
    </main>
  );
}
