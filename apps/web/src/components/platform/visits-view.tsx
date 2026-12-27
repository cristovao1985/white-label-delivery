'use client';

import { useEffect, useState } from 'react';
import { VisitHours } from '@/components/reports/visit-hours';
import { VisitsChart } from '@/components/reports/visits-chart';
import { Alert, Card, Select } from '@/components/ui';
import { platformApi } from '@/lib/platform';
import { ordersPer100 } from '@/lib/visits';

interface PlatformVisits {
  today: string;
  days: { day: string; marketplace: number | null; menus: number | null }[];
  /** 24 posições, da 0h às 23h (ausente enquanto a API publicada for a anterior) */
  hours?: { marketplace: number[]; menus: number[]; orders: number[] };
  stores: { storeId: string; storeName: string; tenantName: string; since: string; visits: number; orders: number }[];
}

const PERIODS = ['7', '30', '90'];
/** par conferido para daltonismo e contraste no fundo branco; a cor é da linha, não da posição */
const MARKET = '#2a78d6';
const MENUS = '#eb6834';

/** Visitas à vitrine e aos cardápios de todas as lojas. */
export function VisitsView() {
  const [days, setDays] = useState('30');
  const [storeId, setStoreId] = useState('');
  const [data, setData] = useState<PlatformVisits | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    platformApi<PlatformVisits>(`/platform/visits?days=${days}${storeId ? `&storeId=${storeId}` : ''}`)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [days, storeId]);

  const name = (s: PlatformVisits['stores'][number]) => (s.storeName === s.tenantName ? s.tenantName : `${s.tenantName} · ${s.storeName}`);
  const store = data?.stores.find((s) => s.storeId === storeId);
  const sum = (k: 'marketplace' | 'menus') => (data?.days ?? []).reduce((n, d) => n + (d[k] ?? 0), 0);
  const menus = { label: store ? name(store) : 'Cardápios das lojas', color: MENUS, values: data?.days.map((d) => d.menus) ?? [] };
  const series = store ? [menus] : [{ label: 'Vitrine', color: MARKET, values: data?.days.map((d) => d.marketplace) ?? [] }, menus];
  const empty = series.every((s) => s.values.every((v) => v === null));

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-full bg-white p-1 ring-1 ring-zinc-200">
          {PERIODS.map((p) => (
            <button key={p} onClick={() => setDays(p)} aria-pressed={days === p} className={`rounded-full px-3 py-1 text-sm ${days === p ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}>
              {p} dias
            </button>
          ))}
        </div>
        <Select value={storeId} onChange={(e) => setStoreId(e.target.value)} className="w-full sm:w-72" aria-label="Loja">
          <option value="">Vitrine e todas as lojas</option>
          {data?.stores.map((s) => (
            <option key={s.storeId} value={s.storeId}>
              {name(s)}
            </option>
          ))}
        </Select>
      </div>

      {error && <Alert>{error}</Alert>}
      {!data && !error && <p className="text-zinc-500">Carregando…</p>}
      {data && (
        <>
          <Card title="Visitas por dia">
            {empty ? (
              <p className="py-10 text-center text-sm text-zinc-500">Nenhuma visita contada ainda. Assim que alguém abrir a vitrine ou um cardápio, ela aparece aqui.</p>
            ) : (
              <div className="flex flex-col gap-5">
                <dl className="flex flex-wrap gap-x-8 gap-y-3">
                  {!store && (
                    <div>
                      <dt className="text-xs text-zinc-500">Vitrine</dt>
                      <dd className="text-2xl font-semibold">{sum('marketplace').toLocaleString('pt-BR')}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-xs text-zinc-500">{menus.label}</dt>
                    <dd className="text-2xl font-semibold">{sum('menus').toLocaleString('pt-BR')}</dd>
                  </div>
                </dl>
                <VisitsChart days={data.days.map((d) => d.day)} today={data.today} series={series} />
              </div>
            )}
            <p className="mt-3 text-xs text-zinc-500">
              Cada aparelho conta uma vez por dia na vitrine e uma vez em cada cardápio. Quem está com o painel aberto no mesmo navegador não conta.
            </p>
          </Card>

          {!empty && data.hours && (
            <Card title="Horários das visitas">
              <VisitHours
                peakLabel={store ? undefined : 'horário com mais visitas na vitrine'}
                series={[
                  ...(store ? [] : [{ label: 'Vitrine', color: MARKET, values: data.hours.marketplace }]),
                  { label: menus.label, color: MENUS, values: data.hours.menus },
                  { label: 'Pedidos pelo cardápio', color: '#52525b', values: data.hours.orders },
                ]}
              />
              <p className="mt-3 text-xs text-zinc-500">Vale a hora da primeira visita do dia de cada aparelho.</p>
            </Card>
          )}

          {data.stores.length > 0 && (
            <Card title="Por loja">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[26rem] text-sm">
                  <thead>
                    <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500">
                      <th className="py-2 font-medium">Loja</th>
                      <th className="py-2 text-right font-medium">Visitas</th>
                      <th className="py-2 text-right font-medium">Pedidos pelo cardápio</th>
                      <th className="py-2 text-right font-medium">A cada 100 visitas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 tabular-nums">
                    {data.stores.map((s) => (
                      <tr key={s.storeId} className={s.storeId === storeId ? 'bg-zinc-50' : ''}>
                        <td className="py-2 pr-2">
                          <button onClick={() => setStoreId(s.storeId === storeId ? '' : s.storeId)} className="text-left font-medium hover:underline">
                            {name(s)}
                          </button>
                        </td>
                        <td className="py-2 text-right">{s.visits.toLocaleString('pt-BR')}</td>
                        <td className="py-2 text-right">{s.orders.toLocaleString('pt-BR')}</td>
                        <td className="py-2 text-right">{ordersPer100(s.orders, s.visits) ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </>
  );
}
