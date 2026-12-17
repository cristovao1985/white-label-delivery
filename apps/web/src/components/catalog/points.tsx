'use client';

import { useState } from 'react';
import { Star } from 'lucide-react';
import { formatBRL } from '@/lib/api';
import { pts, type PointsReward, type PointsRules } from '@/lib/points';
import { Sheet } from './sheet';

/** Faixa do cardápio: a loja tem programa de pontos; toque para ver os prêmios. */
export function PointsBanner({ rules, kiosk }: { rules: PointsRules; /** totem: letras maiores, e a troca é com o atendente */ kiosk?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`flex w-full items-center gap-2 rounded-xl bg-brand/10 px-3 text-left text-zinc-800 ${kiosk ? 'mb-3 py-3 text-base sm:mb-5 sm:px-5 sm:py-4 sm:text-xl short:mb-2! short:py-2! short:text-sm!' : 'mt-3 py-2 text-sm'}`}>
        <Star aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1">
          <strong>Junte pontos:</strong> a cada R$ 1, {pts(rules.pointsPerReal)}
          {rules.rewards[0] ? ` para trocar por prêmios.` : '.'}
        </span>
        <span className="shrink-0 font-medium underline">{rules.rewards.length ? 'Ver prêmios' : 'Como funciona'}</span>
      </button>
      {open && (
        <Sheet onClose={() => setOpen(false)} label="Programa de pontos">
          <div className={`flex flex-col gap-4 px-5 py-5 ${kiosk ? 'text-base sm:text-lg' : 'text-sm'}`}>
            <h2 className="pr-10 text-lg font-semibold">Programa de pontos</h2>
            <p className="text-zinc-700">
              A cada R$ 1 em produtos você ganha {pts(rules.pointsPerReal)}. Eles entram quando o pedido é concluído e ficam no seu número de telefone.
              {rules.welcomePoints > 0 && ` No primeiro pedido você ganha mais ${pts(rules.welcomePoints)}.`}
              {rules.validDays ? ` Os pontos vencem se você ficar ${rules.validDays} dias sem juntar.` : ''}
            </p>
            {rules.rewards.length > 0 && (
              <ul className="divide-y divide-zinc-100 rounded-xl ring-1 ring-zinc-200">
                {rules.rewards.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                    {r.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.imageUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                    )}
                    <span className="min-w-0 flex-1 break-words font-medium">{r.label}</span>
                    <span className="shrink-0 text-zinc-600">{pts(r.points)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-zinc-600">
              {kiosk
                ? 'Para juntar, digite seu WhatsApp ao finalizar. Para trocar, peça ao atendente no caixa ou use o nosso cardápio no celular.'
                : 'Para trocar, digite seu celular ao finalizar o pedido e escolha o prêmio no pagamento.'}
            </p>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Na finalização: saldo do telefone e os prêmios que ele já pode trocar. */
export function PointsCheckout({
  rules,
  balance,
  selected,
  value,
  onPick,
  willEarn,
  preview,
}: {
  rules: PointsRules;
  balance: number;
  selected: string;
  /** quanto o prêmio desconta neste pedido, ou por que não dá */
  value: (r: PointsReward) => { cents: number; problem?: string; addable?: boolean };
  onPick: (r: PointsReward | null) => void;
  willEarn: number;
  /** primeiro passo: só mostra (a troca é no pagamento) */
  preview?: boolean;
}) {
  const can = rules.rewards.filter((r) => r.points <= balance);
  const next = rules.rewards.find((r) => r.points > balance);
  const header = (
    <p className="text-sm text-zinc-700">
      Você tem <strong className="text-zinc-900">{pts(balance)}</strong>.
      {preview && can.length > 0 && ' Já dá para trocar: escolha o prêmio no pagamento.'}
      {!can.length && next && ` Faltam ${(next.points - balance).toLocaleString('pt-BR')} para ganhar ${next.label}.`}
      {willEarn > 0 && <span className="block text-zinc-500">Este pedido rende {pts(willEarn)} quando for concluído.</span>}
    </p>
  );
  if (preview || !can.length) return <div className="rounded-xl bg-zinc-50 px-4 py-3">{header}</div>;
  return (
    <div className="flex flex-col gap-2">
      {header}
      {can.map((r) => {
        const v = value(r);
        const on = selected === r.id && !v.problem;
        const blocked = !!v.problem && !v.addable;
        return (
          <label
            key={r.id}
            className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm ring-1 ${on ? 'bg-emerald-50 ring-emerald-300' : 'bg-white ring-zinc-200'} ${blocked ? 'text-zinc-400' : 'cursor-pointer'}`}
          >
            <input type="checkbox" checked={on} disabled={blocked} onChange={(e) => onPick(e.target.checked ? r : null)} className="h-4 w-4 accent-[var(--brand-primary)]" />
            <span className="min-w-0 flex-1">
              <span className="block break-words font-medium">{r.label}</span>
              <span className={`block text-xs ${blocked ? 'text-zinc-500' : 'text-zinc-600'}`}>
                {on ? `Desconto de ${formatBRL(v.cents)} neste pedido.` : v.addable ? 'Toque para colocar na sacola.' : (v.problem ?? 'Não junta com cupom.')}
              </span>
            </span>
            <span className="shrink-0 text-xs font-medium text-zinc-600">{pts(r.points)}</span>
          </label>
        );
      })}
    </div>
  );
}
