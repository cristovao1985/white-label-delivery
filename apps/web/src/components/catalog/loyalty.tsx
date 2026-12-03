'use client';

import { Gift } from 'lucide-react';
import { formatBRL } from '@/lib/api';
import type { LoyaltyRules, LoyaltyStatus } from '@/lib/catalog';

/** Bolinhas do cartão (selos já ganhos preenchidos). */
export function Stamps({ done, total }: { done: number; total: number }) {
  return (
    <span className="flex flex-wrap gap-1" aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-3 w-3 rounded-full ${i < done ? 'bg-brand' : 'bg-zinc-200'}`} />
      ))}
    </span>
  );
}

export const loyaltyRule = (r: LoyaltyRules) =>
  `A cada ${r.ordersRequired} pedidos${r.minOrderCents ? ` acima de ${formatBRL(r.minOrderCents)}` : ''}, ganhe ${formatBRL(r.rewardCents)} de desconto.`;

/** Faixa do cardápio: avisa que a loja tem cartão fidelidade. */
export function LoyaltyBanner({ rules }: { rules: LoyaltyRules }) {
  return (
    <p className="mt-3 flex items-center gap-2 rounded-xl bg-brand/10 px-3 py-2 text-sm text-zinc-800">
      <Gift aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0" />
      <span>
        <strong>Cartão fidelidade:</strong> {loyaltyRule(rules)}
      </span>
    </p>
  );
}

/** Na finalização: selos do telefone e o prêmio para usar. */
export function LoyaltyCheckout({
  status,
  using,
  onUse,
  subtotalCents,
  preview,
}: {
  status: LoyaltyStatus;
  using: boolean;
  onUse?: (v: boolean) => void;
  subtotalCents: number;
  /** primeiro passo: só mostra (o prêmio é usado no pagamento) */
  preview?: boolean;
}) {
  const missing = status.ordersRequired - status.stamps;
  if (status.available > 0 && preview) {
    return (
      <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
        <Gift aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0" />
        <span>
          Você tem <strong>{formatBRL(status.rewardCents)}</strong> de desconto para usar. É só marcar no pagamento.
        </span>
      </p>
    );
  }
  if (status.available > 0) {
    const value = Math.min(status.rewardCents, subtotalCents);
    return (
      <label className={`flex cursor-pointer items-start gap-3 rounded-xl px-4 py-3 text-sm ring-1 ${using ? 'bg-emerald-50 ring-emerald-300' : 'bg-white ring-zinc-200'}`}>
        <input type="checkbox" checked={using} onChange={(e) => onUse?.(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--brand-primary)]" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Você ganhou {formatBRL(status.rewardCents)} no cartão fidelidade!</span>
          <span className="block text-zinc-600">
            {using ? `Desconto de ${formatBRL(value)} neste pedido.` : 'Marque para usar neste pedido (não junta com cupom).'}
          </span>
        </span>
      </label>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-zinc-50 px-4 py-3 text-sm">
      <Stamps done={status.stamps} total={status.ordersRequired} />
      <span className="text-zinc-700">
        {status.stamps} de {status.ordersRequired} pedidos. Falta{missing === 1 ? '' : 'm'} {missing} para ganhar {formatBRL(status.rewardCents)}.
        {status.minOrderCents > 0 && <span className="text-zinc-500"> Contam pedidos acima de {formatBRL(status.minOrderCents)}.</span>}
      </span>
    </div>
  );
}
