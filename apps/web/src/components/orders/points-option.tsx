'use client';

import { Star } from 'lucide-react';
import { formatBRL } from '@/lib/api';
import { pts, type PointsReward } from '@/lib/points';

/** Novo pedido: pontos do cliente encontrado e a troca por prêmio. */
export function PointsOption({
  balance,
  rewards,
  selected,
  value,
  onPick,
}: {
  balance: number;
  rewards: PointsReward[];
  selected: string;
  value: (r: PointsReward) => { cents: number; problem?: string; addable?: boolean };
  onPick: (r: PointsReward | null) => void;
}) {
  const can = rewards.filter((r) => r.points <= balance);
  const next = rewards.find((r) => r.points > balance);
  return (
    <div className="-mt-2 flex flex-col gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-950 ring-1 ring-amber-100">
      <span className="flex items-center gap-1.5">
        <Star aria-hidden strokeWidth={1.75} className="h-4 w-4" />
        <span>
          <strong>{pts(balance)}</strong>
          {can.length ? '. Toque no prêmio para usar neste pedido:' : next ? ` · faltam ${(next.points - balance).toLocaleString('pt-BR')} para ${next.label}` : ''}
        </span>
      </span>
      {can.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {can.map((r) => {
            const v = value(r);
            const on = selected === r.id && !v.problem;
            const blocked = !!v.problem && !v.addable;
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={on}
                disabled={blocked}
                title={v.problem}
                onClick={() => onPick(on ? null : r)}
                className={`rounded-lg px-2.5 py-1.5 text-left text-xs ring-1 transition ${on ? 'bg-amber-900 text-white ring-amber-900' : blocked ? 'bg-white/60 text-zinc-500 ring-amber-100' : 'bg-white text-zinc-800 ring-amber-300 hover:ring-amber-600'}`}
              >
                {on ? '✓ ' : ''}
                {r.label} · {pts(r.points)}
                {on && ` · − ${formatBRL(v.cents)}`}
                {blocked && <span className="block">{v.problem}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
