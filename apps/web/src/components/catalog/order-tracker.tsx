'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Check } from '@/components/icons';
import { formatBRL, optionLabel } from '@/lib/api';
import { qtyLabel } from '@/lib/weight';
import { PAYMENT_LABELS } from '@/lib/payments';
import { PUBLIC_API_URL, type PublicBranding, type PublicOrder } from '@/lib/catalog';
import { myOrders, summarize } from '@/lib/my-orders';
import { ChevronLeft, Gamepad2 } from 'lucide-react';
import { AppBackLink } from './app-back-link';
import { MemoryGame } from './memory-game';
import { PushCard } from './push-card';
import { TableBill } from './table-bill';
import { ReviewCard } from './review-card';
import { Stamps } from './loyalty';
import { pts } from '@/lib/points';
import { WhatsAppOrderCard, whatsappNumber } from './whatsapp-order';

const noop = () => () => {};

/** "hoje às 19:30", "amanhã às 12:00", "sáb. 06/12 às 19:30" */
function scheduledText(iso: string) {
  const d = new Date(iso);
  const day = (offset: number) => new Date(new Date().setHours(0, 0, 0, 0) + offset * 86_400_000).toDateString();
  const label =
    d.toDateString() === day(0)
      ? 'hoje'
      : d.toDateString() === day(1)
        ? 'amanhã'
        : d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace(',', '');
  return `${label} às ${time(iso)}`;
}

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');

export function OrderTracker({
  initial,
  tenantKey,
  branding,
  base,
  menuHref,
}: {
  initial: PublicOrder;
  tenantKey: string;
  branding: PublicBranding;
  base: string;
  /** cardápio da loja do pedido */
  menuHref: string;
}) {
  const [order, setOrder] = useState(initial);
  const [playing, setPlaying] = useState(false);
  const finished = order.status === 'completed' || order.status === 'cancelled';

  // atualiza enquanto o pedido estiver em andamento (mais rápido quando já está com o entregador)
  const onTheWay = order.status === 'dispatch';
  useEffect(() => {
    if (finished) return;
    const t = setInterval(
      async () => {
        const res = await fetch(`${PUBLIC_API_URL}/public/catalog/${tenantKey}/orders/${order.id}`).catch(() => null);
        if (!res?.ok) return;
        const next: PublicOrder = await res.json();
        setOrder((prev) => {
          // virou a vez dele (ou acabou de sair): vibra o celular, se a página estiver aberta
          const turned = (!prev.route?.next && next.route?.next) || (!prev.route?.started && next.route?.started);
          if (turned && typeof navigator !== 'undefined') navigator.vibrate?.([200, 100, 200]);
          return next;
        });
      },
      onTheWay ? 10_000 : 15_000,
    );
    return () => clearInterval(t);
  }, [finished, onTheWay, order.id, tenantKey]);

  // guarda/atualiza em "Meus pedidos" (também quando o pedido é aberto pelo link)
  useEffect(() => {
    if (order.tableBill) return; // a conta da mesa é de quem está com o papel
    myOrders.save(tenantKey, {
      id: order.id,
      number: order.number,
      storeSlug: order.storeSlug,
      storeName: order.storeName,
      brandName: branding.displayName,
      placedAt: order.placedAt,
      totalCents: order.totalCents,
      status: order.status,
      type: order.type,
      summary: summarize(order.items),
    });
  }, [order, tenantKey]);

  const route = order.type === 'delivery' && order.status === 'dispatch' ? order.route : null;
  const waiting = route ? !route.started : false;
  const courier = route?.courierFirstName ?? 'O entregador';
  const steps = [
    { key: 'placed', label: 'Pedido recebido', at: order.placedAt },
    { key: 'preparing', label: 'Em preparo', at: order.preparingAt },
    {
      key: 'dispatch',
      label: order.type !== 'delivery' ? 'Pronto para retirar' : waiting ? 'Pronto! Aguardando o entregador sair' : 'Saiu para entrega',
      at: route ? route.departedAt : order.dispatchedAt,
    },
    { key: 'completed', label: order.type === 'delivery' ? 'Entregue' : 'Finalizado', at: order.completedAt },
  ];
  const current = steps.findIndex((s) => s.key === order.status);
  const heading = route?.next ? `${courier} está a caminho de você!` : steps[current]?.label;
  const waNumber = whatsappNumber(order.storePhone);
  const whatsapp = waNumber ? `https://wa.me/${waNumber}` : null;
  // acabou de finalizar (o carrinho manda ?novo=1): o convite do WhatsApp vem em destaque
  const justPlaced = useSyncExternalStore(noop, () => new URLSearchParams(window.location.search).has('novo'), () => false);

  if (order.tableBill)
    return <TableBill order={order} tenantKey={tenantKey} branding={branding} menuHref={menuHref} onReviewed={(review) => setOrder((o) => ({ ...o, review, canReview: false }))} />;

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-8">
      {/* volta ao cardápio sem rolar a página (e "Lojas" no app instalado) */}
      <div className="flex flex-wrap items-center gap-2">
        <AppBackLink base={base} className="w-fit" />
        <a
          href={menuHref}
          className="inline-flex w-fit items-center gap-0.5 rounded-full bg-white py-1.5 pl-2 pr-3 text-sm font-medium text-zinc-800 shadow-sm ring-1 ring-zinc-200 hover:ring-zinc-400"
        >
          <ChevronLeft aria-hidden className="h-4 w-4" />
          Voltar ao cardápio
        </a>
      </div>
      <header className="flex items-center gap-3">
        {branding.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoUrl} alt="" className="h-12 w-12 rounded-xl bg-white object-contain" />
        ) : (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand text-xl font-bold text-brand-contrast">{branding.displayName[0]}</div>
        )}
        <div>
          <div className="font-semibold">{branding.displayName}</div>
          <div className="text-sm text-zinc-500">{order.storeName}</div>
        </div>
      </header>

      <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-zinc-200">
        <p className="text-sm text-zinc-500">Pedido #{order.number}</p>
        {order.status === 'cancelled' ? (
          <>
            <h1 className="mt-1 text-xl font-semibold text-red-600">Pedido cancelado</h1>
            {order.cancelReason && <p className="mt-1 text-sm text-zinc-600">Motivo: {order.cancelReason}</p>}
          </>
        ) : (
          <>
            <h1 className="mt-1 text-xl font-semibold">{heading}</h1>
            {route?.started && (
              <p
                className={`mt-2 rounded-xl px-3 py-2 text-sm font-medium ${route.next ? 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200' : 'bg-amber-50 text-amber-900'}`}
              >
                {route.next
                  ? '🛵 Você é a próxima entrega. Fique de olho no portão!'
                  : `🛵 Saiu para entrega · ${route.stopsBefore} ${route.stopsBefore === 1 ? 'entrega antes da sua' : 'entregas antes da sua'}`}
              </p>
            )}
            {waiting && <p className="mt-2 text-sm text-zinc-600">Seu pedido está pronto e vai sair com o entregador em instantes.</p>}
            {!finished && order.scheduledFor && order.status === 'placed' && (
              <p className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-sm font-medium text-sky-900 ring-1 ring-sky-200">
                Agendado para {scheduledText(order.scheduledFor)} · a loja prepara perto do horário
              </p>
            )}
            {!finished && order.estimatedDeliveryAt && !(order.scheduledFor && order.status === 'placed') && (
              <p className="text-sm text-zinc-600">
                Previsão: até {time(order.estimatedDeliveryAt)} · esta página atualiza sozinha
              </p>
            )}
            <ol className="mt-5 flex flex-col gap-3">
              {steps.map((s, i) => (
                <li key={s.key} className="flex items-center gap-3">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      i <= current ? 'bg-brand text-brand-contrast' : 'bg-zinc-200 text-zinc-500'
                    }`}
                  >
                    {i < current || order.status === 'completed' ? <Check aria-hidden strokeWidth={2.5} className="h-3.5 w-3.5" /> : i + 1}
                  </span>
                  <span className={`flex-1 text-sm ${i <= current ? 'font-medium' : 'text-zinc-400'}`}>{s.label}</span>
                  <span className="text-xs text-zinc-400">{time(s.at)}</span>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      {order.status !== 'cancelled' && order.status !== 'completed' && (
        <>
          <PushCard tenantKey={tenantKey} orderId={order.id} />
          <WhatsAppOrderCard order={order} storeLabel={branding.displayName} highlight={justPlaced} />
          {/* passatempo enquanto espera (sem prêmio; fecha quando quiser) */}
          <button
            onClick={() => setPlaying(true)}
            className="flex items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-zinc-200 hover:ring-zinc-400"
          >
            <Gamepad2 aria-hidden strokeWidth={1.75} className="h-6 w-6 shrink-0 text-zinc-700" />
            <span className="min-w-0 flex-1 text-sm">
              <span className="block font-semibold">Jogar enquanto espera</span>
              <span className="block text-zinc-600">Jogo da memória com o cardápio da loja.</span>
            </span>
            <span className="shrink-0 text-sm font-medium text-zinc-800">Jogar</span>
          </button>
        </>
      )}

      {/* pedido concluído: estrelas para a loja (até 7 dias) */}
      {order.status === 'completed' && (order.review || order.canReview) && (
        <ReviewCard tenantKey={tenantKey} orderId={order.id} review={order.review ?? null} onSaved={(review) => setOrder((o) => ({ ...o, review, canReview: false }))} />
      )}

      {order.loyalty && order.status !== 'cancelled' && (
        <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-zinc-200">
          <p className="font-semibold">Cartão fidelidade</p>
          <Stamps done={order.loyalty.stamps} total={order.loyalty.ordersRequired} />
          <p className="text-zinc-600">
            {order.loyalty.available > 0
              ? `Você tem ${formatBRL(order.loyalty.rewardCents)} de desconto para usar no próximo pedido!`
              : `${order.loyalty.stamps} de ${order.loyalty.ordersRequired} pedidos. Ao completar, ganhe ${formatBRL(order.loyalty.rewardCents)} de desconto.`}
            {order.status !== 'completed' && ' Este pedido conta quando for concluído.'}
          </p>
        </section>
      )}

      {order.points && order.status !== 'cancelled' && (
        <section className="flex flex-col gap-1 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-zinc-200">
          <p className="font-semibold">Seus pontos: {order.points.balance.toLocaleString('pt-BR')}</p>
          <p className="text-zinc-600">
            {order.points.earned > 0
              ? `Você ganhou ${pts(order.points.earned)} com este pedido.`
              : order.status === 'completed'
                ? 'Use no próximo pedido, na tela de pagamento.'
                : 'Os pontos deste pedido entram quando ele for concluído.'}
          </p>
        </section>
      )}

      <section className="rounded-2xl bg-white p-5 text-sm shadow-sm ring-1 ring-zinc-200">
        <h2 className="mb-3 font-semibold">Resumo</h2>
        <ul className="flex flex-col gap-2">
          {order.items.map((it, i) => (
            <li key={i} className="flex justify-between gap-3">
              <div>
                <span className="font-medium">
                  {qtyLabel(it.quantity, it.soldByWeight)} {it.name}
                </span>
                {it.options.map((o, j) => (
                  <div key={j} className="text-zinc-500">
                    {o.quantity > 1 && `${o.quantity}x `}
                    {optionLabel(o)}
                  </div>
                ))}
                {it.notes && <div className="italic text-zinc-500">“{it.notes}”</div>}
              </div>
              <span>{formatBRL(it.totalCents)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-4 flex flex-col gap-1 border-t border-zinc-100 pt-3">
          <div className="flex justify-between">
            <dt className="text-zinc-500">Subtotal</dt>
            <dd>{formatBRL(order.subtotalCents)}</dd>
          </div>
          {order.type === 'delivery' && (
            <div className="flex justify-between">
              <dt className="text-zinc-500">Entrega</dt>
              <dd>{order.deliveryFeeCents ? formatBRL(order.deliveryFeeCents) : 'Grátis'}</dd>
            </div>
          )}
          {order.discountCents > 0 && (
            <div className="flex justify-between text-emerald-700">
              <dt>{order.pointsUsed ? `Pontos (${order.pointsReward})` : order.loyaltyReward ? 'Cartão fidelidade' : `Desconto${order.couponCode ? ` (${order.couponCode})` : ''}`}</dt>
              <dd>− {formatBRL(order.discountCents)}</dd>
            </div>
          )}
          <div className="flex justify-between font-semibold">
            <dt>Total</dt>
            <dd>{formatBRL(order.totalCents)}</dd>
          </div>
          <div className="flex justify-between text-zinc-500">
            <dt>Pagamento</dt>
            <dd>
              {PAYMENT_LABELS[order.paymentMethod]}
              {order.paymentBrand ? ` ${order.paymentBrand}` : ''}
              {order.changeForCents ? ` · troco para ${formatBRL(order.changeForCents)}` : ''}
            </dd>
          </div>
        </dl>
        {order.deliveryAddress && (
          <p className="mt-3 border-t border-zinc-100 pt-3 text-zinc-600">
            Entregar em: {order.deliveryAddress.street}, {order.deliveryAddress.number}
            {order.deliveryAddress.complement ? ` – ${order.deliveryAddress.complement}` : ''} · {order.deliveryAddress.neighborhood}
          </p>
        )}
        {order.tableLabel && <p className="mt-3 border-t border-zinc-100 pt-3 text-zinc-600">Mesa/comanda: {order.tableLabel}</p>}
      </section>

      <div className="flex flex-wrap gap-2">
        {whatsapp && (
          <a href={whatsapp} target="_blank" rel="noreferrer" className="flex-1 rounded-xl border border-zinc-300 bg-white py-3 text-center text-sm font-medium">
            Falar com a loja
          </a>
        )}
        {/* link comum (recarrega): sempre abre o cardápio do zero, no topo, com preços e horários atualizados */}
        <a href={menuHref} className="flex-1 rounded-xl bg-brand py-3 text-center text-sm font-medium text-brand-contrast">
          Fazer outro pedido
        </a>
      </div>

      {playing && (
        <MemoryGame
          tenantKey={tenantKey}
          storeSlug={order.storeSlug}
          branding={branding}
          orderNumber={order.number}
          statusText={order.status === 'cancelled' ? 'Pedido cancelado' : (heading ?? '')}
          onClose={() => setPlaying(false)}
        />
      )}
    </div>
  );
}
