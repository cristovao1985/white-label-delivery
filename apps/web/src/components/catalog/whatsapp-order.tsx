'use client';

import { Fragment, useSyncExternalStore } from 'react';
import { formatBRL, optionLabel } from '@/lib/api';
import { PAYMENT_LABELS, type PublicOrder } from '@/lib/catalog';

/** Número da loja no formato do wa.me (com 55 quando vier só com DDD). */
export function whatsappNumber(phone: string | null) {
  const d = (phone ?? '').replace(/\D/g, '');
  if (d.length < 10) return null;
  return d.length <= 11 ? `55${d}` : d;
}

/**
 * Mensagem do pedido para o cliente mandar à loja pelo WhatsApp.
 * Usa a formatação do WhatsApp (*negrito*, _itálico_) e emojis para ficar fácil de ler no celular do atendente.
 */
export function orderMessage(o: PublicOrder, storeLabel: string, trackUrl: string) {
  const lines: string[] = [];
  lines.push(`Olá, ${storeLabel}! 👋`, 'Acabei de fazer um pedido pelo site:', '');
  lines.push(`🧾 *Pedido #${o.number}*`, `👤 ${o.customerName}`, '');
  lines.push('*Itens*');
  for (const it of o.items) {
    lines.push(`${it.quantity}x ${it.name} · ${formatBRL(it.totalCents)}`);
    for (const op of it.options) lines.push(`   • ${op.quantity > 1 ? `${op.quantity}x ` : ''}${optionLabel(op)}`);
    if (it.notes) lines.push(`   _Obs.: ${it.notes}_`);
  }
  lines.push('');
  lines.push(`Subtotal: ${formatBRL(o.subtotalCents)}`);
  if (o.type === 'delivery') lines.push(`🛵 Entrega: ${o.deliveryFeeCents ? formatBRL(o.deliveryFeeCents) : 'grátis'}`);
  if (o.discountCents > 0) lines.push(`🏷️ Desconto${o.couponCode ? ` (${o.couponCode})` : ''}: − ${formatBRL(o.discountCents)}`);
  lines.push(`💰 *Total: ${formatBRL(o.totalCents)}*`);
  lines.push(`💳 Pagamento: ${PAYMENT_LABELS[o.paymentMethod]}${o.changeForCents ? ` (troco para ${formatBRL(o.changeForCents)})` : ''}`);
  lines.push('');
  if (o.type === 'delivery' && o.deliveryAddress) {
    const a = o.deliveryAddress;
    lines.push(`📍 *Entregar em:* ${a.street}, ${a.number}${a.complement ? ` – ${a.complement}` : ''} · ${a.neighborhood}`);
  } else if (o.type === 'pickup') {
    lines.push('🛍️ *Vou retirar na loja*');
  } else if (o.tableLabel) {
    lines.push(`🍽️ *Mesa/comanda:* ${o.tableLabel}`);
  }
  if (o.notes) lines.push(`📝 Obs.: ${o.notes}`);
  lines.push('', `Acompanhar o pedido: ${trackUrl}`);
  return lines.join('\n');
}

/** *negrito* e _itálico_ como o WhatsApp mostra (só na prévia). */
function WhatsAppText({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i) => (
        <Fragment key={i}>
          {line.split(/(\*[^*]+\*|_[^_]+_)/g).map((part, j) =>
            part.startsWith('*') && part.endsWith('*') && part.length > 2 ? (
              <strong key={j}>{part.slice(1, -1)}</strong>
            ) : part.startsWith('_') && part.endsWith('_') && part.length > 2 ? (
              <em key={j}>{part.slice(1, -1)}</em>
            ) : (
              <Fragment key={j}>{part}</Fragment>
            ),
          )}
          <br />
        </Fragment>
      ))}
    </>
  );
}

const noop = () => () => {};

/**
 * "Acompanhe pelo WhatsApp": prévia da mensagem e botão que abre a conversa com a loja já com o texto.
 * O cliente só toca em enviar. Em destaque logo depois de finalizar (`highlight`).
 */
export function WhatsAppOrderCard({ order, storeLabel, highlight }: { order: PublicOrder; storeLabel: string; highlight: boolean }) {
  // o link de acompanhamento é a própria página (endereço só existe no navegador)
  const trackUrl = useSyncExternalStore(noop, () => window.location.href.split('?')[0], () => '');
  const number = whatsappNumber(order.storePhone);
  if (!number || !trackUrl) return null;

  const text = orderMessage(order, storeLabel, trackUrl);
  const href = `https://wa.me/${number}?text=${encodeURIComponent(text)}`;

  return (
    <section className={`rounded-2xl bg-white p-5 shadow-sm ${highlight ? 'ring-2 ring-[#25D366]' : 'ring-1 ring-zinc-200'}`}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-white" aria-hidden>
          <WhatsAppIcon />
        </span>
        <div>
          <h2 className="font-semibold">Acompanhe pelo WhatsApp</h2>
          <p className="text-sm text-zinc-600">Envie o resumo do pedido para a loja. Assim vocês conversam por lá se precisar de algo.</p>
        </div>
      </div>

      {/* prévia no estilo da conversa do WhatsApp */}
      <div className="mt-4 rounded-xl bg-[#efeae2] p-3">
        <div className="ml-auto max-w-[92%] whitespace-pre-wrap break-words rounded-lg rounded-tr-none bg-[#d9fdd3] px-3 py-2 text-[13px] leading-snug text-zinc-900 shadow-sm">
          <WhatsAppText text={text} />
        </div>
      </div>

      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-[#25D366] py-3 text-base font-semibold text-white shadow-sm hover:brightness-95"
      >
        <WhatsAppIcon />
        Enviar no WhatsApp
      </a>
      <p className="mt-2 text-center text-xs text-zinc-500">Abre o WhatsApp com a mensagem pronta. É só tocar em enviar.</p>
    </section>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.6.3-.2.2-.8.8-.8 2s.8 2.3 1 2.5c.1.2 1.7 2.6 4.1 3.6 1.5.7 2.1.7 2.9.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.4-.3Z" />
    </svg>
  );
}
