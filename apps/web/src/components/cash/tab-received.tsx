import { formatBRL } from '@/lib/api';
import type { CashSummary } from '@/lib/cash';
import { TAB_METHOD_LABEL, TAB_MONEY } from '@/lib/customers';

/** Fiado pago neste caixa, de vendas de qualquer dia. Não soma de novo no faturamento. */
export function TabReceived({ list }: { list: NonNullable<CashSummary['tabReceived']> }) {
  if (!list.length) return null;
  const money = list.filter((t) => TAB_MONEY.includes(t.method)).reduce((n, t) => n + t.totalCents, 0);
  return (
    <div className="rounded-xl p-3 ring-1 ring-zinc-200">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <h3 className="font-semibold text-zinc-700">Fiado recebido neste caixa</h3>
        <span className="font-semibold tabular-nums">{formatBRL(money)}</span>
      </div>
      <ul className="mt-1 text-sm">
        {list.map((t) => (
          <li key={t.method} className="flex items-baseline gap-2 py-1">
            <span className="min-w-0 flex-1">
              {TAB_METHOD_LABEL[t.method]}{' '}
              <span className="text-xs text-zinc-500">
                · {t.payments} {t.payments === 1 ? 'recebimento' : 'recebimentos'}
                {!TAB_MONEY.includes(t.method) ? ' · não entra dinheiro, fora do total' : t.method === 'cash' ? ' · já está nos reforços' : ''}
              </span>
            </span>
            <span className={`tabular-nums ${TAB_MONEY.includes(t.method) ? '' : 'text-zinc-500'}`}>{formatBRL(t.totalCents)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-zinc-500">Não conta de novo no faturamento: a venda já contou no dia em que foi feita.</p>
    </div>
  );
}
