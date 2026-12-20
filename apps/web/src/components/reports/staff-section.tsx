'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';

interface StaffReport {
  /** null: a loja não paga comissão */
  commissionPercent: number | null;
  staff: { userId: string; name: string; orders: number; salesCents: number; commissionCents: number | null }[];
}

/** Quanto cada pessoa da equipe vendeu no período (itens que ela lançou) e a comissão, se a loja paga. */
export function StaffSection({ storeId, from, to }: { storeId: string; from: string; to: string }) {
  const key = `${storeId}|${from}|${to}`;
  const [data, setData] = useState<{ key: string; report: StaffReport } | null>(null);

  useEffect(() => {
    let alive = true;
    api<StaffReport>(`/stores/${storeId}/reports/staff?from=${from}&to=${to}`)
      .then((report) => alive && setData({ key: `${storeId}|${from}|${to}`, report }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [storeId, from, to]);

  const r = data?.key === key ? data.report : null;
  if (!r) return null;
  const pays = r.commissionPercent != null;

  return (
    <Card title="Vendas por atendente">
      {r.staff.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">Nenhum pedido concluído com itens lançados pela equipe neste período.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500">
              <th className="py-2 font-medium">Pessoa</th>
              <th className="py-2 text-right font-medium">Pedidos</th>
              <th className="py-2 text-right font-medium">Vendeu</th>
              {pays && <th className="py-2 text-right font-medium">Comissão ({String(r.commissionPercent).replace('.', ',')}%)</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 tabular-nums">
            {r.staff.map((s) => (
              <tr key={s.userId}>
                <td className="py-2 pr-2 font-medium">{s.name}</td>
                <td className="py-2 text-right">{s.orders}</td>
                <td className="py-2 text-right">{formatBRL(s.salesCents)}</td>
                {pays && <td className="py-2 text-right font-medium">{formatBRL(s.commissionCents ?? 0)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-3 text-xs text-zinc-500">
        Só os itens que cada pessoa lançou, em pedidos concluídos, com desconto e sem taxas. Pedidos do app e do totem não entram.
        {pays && ' Pedido com garçom não gera comissão aqui.'}
      </p>
    </Card>
  );
}
