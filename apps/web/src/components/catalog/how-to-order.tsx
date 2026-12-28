'use client';

import { useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { MessageCircle } from '@/components/icons';
import { useMyOrders } from '@/lib/my-orders';

const key = (tenantKey: string) => `dwl.como-pedir.${tenantKey}`;
const EVENT = 'dwl:como-pedir';
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
};
const wasClosed = (tenantKey: string) => {
  try {
    return localStorage.getItem(key(tenantKey)) === '1';
  } catch {
    return false;
  }
};

const STEPS = ['Toque no que você quer', 'Toque em Ver sacola', 'Diga onde entregar e envie'];
const STEPS_NO_DELIVERY = ['Toque no que você quer', 'Toque em Ver sacola', 'Confira e envie'];

/** Para quem nunca pediu por aqui: os três passos, em letra grande, e a saída pelo WhatsApp. */
export function HowToOrder({ tenantKey, delivery, whatsapp }: { tenantKey: string; delivery: boolean; whatsapp: string | null }) {
  const orders = useMyOrders(tenantKey);
  // no servidor fica escondido: quem já pediu não vê a faixa aparecer e sumir
  const closed = useSyncExternalStore(subscribe, () => wasClosed(tenantKey), () => true);
  if (closed || orders.length > 0) return null;

  return (
    <section aria-label="Como fazer o pedido" className="relative mt-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200">
      <h2 className="pr-8 text-base font-semibold">Como fazer seu pedido</h2>
      <button
        type="button"
        aria-label="Fechar as instruções"
        onClick={() => {
          try {
            localStorage.setItem(key(tenantKey), '1');
          } catch {
            // sem armazenamento: volta na próxima visita
          }
          window.dispatchEvent(new Event(EVENT));
        }}
        className="absolute right-1.5 top-1.5 flex h-10 w-10 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100"
      >
        <X aria-hidden className="h-4 w-4" />
      </button>
      <ol className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:gap-5">
        {(delivery ? STEPS : STEPS_NO_DELIVERY).map((s, i) => (
          <li key={s} className="flex items-center gap-2.5 text-[15px] text-zinc-800">
            <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-brand-contrast">
              {i + 1}
            </span>
            {s}
          </li>
        ))}
      </ol>
      {whatsapp && (
        <a href={whatsapp} target="_blank" rel="noreferrer" className="mt-3 flex min-h-10 items-center gap-2 border-t border-zinc-100 pt-3 text-sm text-zinc-600">
          <MessageCircle aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0" />
          <span>
            Dúvida? <span className="font-medium text-zinc-900 underline">Fale com a loja no WhatsApp</span>
          </span>
        </a>
      )}
    </section>
  );
}
