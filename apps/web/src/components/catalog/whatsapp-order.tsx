'use client';

import { Fragment, useEffect, useState, useSyncExternalStore } from 'react';
import { Check } from 'lucide-react';
import { formatBRL, optionLabel } from '@/lib/api';
import { qtyLabel } from '@/lib/weight';
import { PAYMENT_LABELS } from '@/lib/payments';
import type { PublicOrder } from '@/lib/catalog';
import { whatsappNumber } from '@/lib/whatsapp';

export { whatsappNumber };

/**
 * Mensagem do pedido para o cliente mandar à loja pelo WhatsApp.
 * Usa a formatação do WhatsApp (*negrito*, _itálico_) e emojis para ficar fácil de ler no celular do atendente.
 * Sem o link de acompanhamento: ele só interessa ao cliente, que já está na página do pedido.
 */
export function orderMessage(o: PublicOrder, storeLabel: string) {
  const lines: string[] = [];
  lines.push(`Olá, ${storeLabel}! 👋`, 'Acabei de fazer um pedido pelo site:', '');
  lines.push(`🧾 *Pedido #${o.number}*`, `👤 ${o.customerName}`, '');
  lines.push('*Itens*');
  for (const it of o.items) {
    lines.push(`${qtyLabel(it.quantity, it.soldByWeight)} ${it.name} · ${formatBRL(it.totalCents)}`);
    for (const op of it.options) lines.push(`   • ${op.quantity > 1 ? `${op.quantity}x ` : ''}${optionLabel(op)}`);
    if (it.notes) lines.push(`   _Obs.: ${it.notes}_`);
  }
  lines.push('');
  lines.push(`Subtotal: ${formatBRL(o.subtotalCents)}`);
  if (o.type === 'delivery') lines.push(`🛵 Entrega: ${o.deliveryFeeCents ? formatBRL(o.deliveryFeeCents) : 'grátis'}`);
  if (o.discountCents > 0) lines.push(`🏷️ Desconto${o.couponCode ? ` (${o.couponCode})` : ''}: − ${formatBRL(o.discountCents)}`);
  lines.push(`💰 *Total: ${formatBRL(o.totalCents)}*`);
  lines.push(`💳 Pagamento: ${PAYMENT_LABELS[o.paymentMethod]}${o.paymentBrand ? ` ${o.paymentBrand}` : ''}${o.changeForCents ? ` (troco para ${formatBRL(o.changeForCents)})` : ''}`);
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
  return lines.join('\n').trimEnd();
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
 * O cliente só toca em enviar. Logo depois de finalizar (`highlight`), abre um aviso por cima da página
 * com o botão "Acompanhar pedido"; quem não quiser fecha, acompanha por aqui e pode enviar depois pelo quadro.
 */
export function WhatsAppOrderCard({ order, storeLabel, highlight }: { order: PublicOrder; storeLabel: string; highlight: boolean }) {
  const key = `wa-aviso:${order.id}`;
  // o aviso aparece uma vez por pedido (recarregar a página não abre de novo)
  const seen = useSyncExternalStore(noop, () => sessionStorage.getItem(key) === '1', () => true);
  const [closed, setClosed] = useState(false);
  const number = whatsappNumber(order.storePhone);
  const open = highlight && !seen && !closed && !!number;

  const close = () => {
    sessionStorage.setItem(key, '1');
    setClosed(true);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!number) return null;
  const text = orderMessage(order, storeLabel);
  const href = `https://wa.me/${number}?text=${encodeURIComponent(text)}`;

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center" onClick={close}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="wa-aviso-titulo"
            className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700" aria-hidden>
              <Check className="h-8 w-8" strokeWidth={2.5} />
            </span>
            <h2 id="wa-aviso-titulo" className="mt-3 text-lg font-semibold">
              Pronto! A loja já recebeu seu pedido
            </h2>
            <p className="mt-1 text-sm text-zinc-600">
              É o pedido <strong>#{order.number}</strong>. Você não precisa fazer mais nada. Se quiser, fale com a loja pelo WhatsApp: a mensagem já vai pronta.
            </p>
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              onClick={close}
              className="mt-5 flex items-center justify-center gap-2 rounded-xl bg-[#25D366] py-3.5 text-base font-semibold text-white shadow-sm hover:brightness-95"
            >
              <WhatsAppIcon />
              Falar no WhatsApp
            </a>
            <button onClick={close} className="mt-3 w-full py-2 text-sm font-medium text-zinc-600 hover:text-zinc-900">
              Ver meu pedido aqui
            </button>
          </div>
        </div>
      )}
      <section className={`rounded-2xl bg-white p-5 shadow-sm ${highlight ? 'ring-2 ring-[#25D366]' : 'ring-1 ring-zinc-200'}`}>
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-white" aria-hidden>
            <WhatsAppIcon />
          </span>
          <div>
            <h2 className="font-semibold">Acompanhe pelo WhatsApp</h2>
            <p className="text-sm text-zinc-600">A loja já recebeu seu pedido. Se quiser conversar com ela, mande este resumo.</p>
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
    </>
  );
}

function WhatsAppIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.6.3-.2.2-.8.8-.8 2s.8 2.3 1 2.5c.1.2 1.7 2.6 4.1 3.6 1.5.7 2.1.7 2.9.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.4-.3Z" />
    </svg>
  );
}
