'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';
import type { CustomerPoints as Data } from '@/lib/points';

const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

function entryLabel(e: Data['entries'][number]) {
  const order = e.orderNumber ? ` #${e.orderNumber}` : '';
  if (e.kind === 'earn') return `Pedido${order}`;
  if (e.kind === 'welcome') return 'Bônus do primeiro pedido';
  if (e.kind === 'redeem') return `Trocou por ${e.reason ?? 'prêmio'}${order ? ` (pedido${order})` : ''}`;
  if (e.kind === 'expire') return 'Pontos vencidos';
  return `${e.reason ?? 'Ajuste'}${e.createdByName ? ` (${e.createdByName})` : ''}`;
}

/** Pontos na ficha do cliente: saldo, extrato e ajuste manual. Some se a marca nunca usou pontos com ele. */
export function CustomerPoints({ customerId }: { customerId: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [adjusting, setAdjusting] = useState<1 | -1 | null>(null);
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<Data>(`/customers/${customerId}/points`).then(setD).catch(() => {}), [customerId]);
  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    const n = Number(points);
    if (!Number.isInteger(n) || n < 1) return setError('Informe quantos pontos');
    if (reason.trim().length < 3) return setError('Escreva o motivo');
    setBusy(true);
    setError('');
    try {
      setD(await api<Data>(`/customers/${customerId}/points`, { method: 'POST', json: { points: n * adjusting!, reason: reason.trim() }, notify: 'Pontos atualizados' }));
      setAdjusting(null);
      setPoints('');
      setReason('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!d || (!d.isActive && !d.entries.length)) return null;
  return (
    <section>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">Pontos: {d.balance.toLocaleString('pt-BR')}</h3>
        {!d.isActive && <span className="text-xs text-zinc-500">programa desligado</span>}
        {d.isActive && !adjusting && (
          <span className="ml-auto flex gap-2">
            <Button variant="ghost" className="py-1 text-xs" onClick={() => setAdjusting(1)}>
              Dar pontos
            </Button>
            {d.balance > 0 && (
              <Button variant="ghost" className="py-1 text-xs" onClick={() => setAdjusting(-1)}>
                Tirar pontos
              </Button>
            )}
          </span>
        )}
      </div>
      {adjusting && (
        <div className="mb-2 flex flex-col gap-3 rounded-xl p-3 ring-1 ring-zinc-200">
          <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
            <Field label={adjusting > 0 ? 'Dar quantos' : 'Tirar quantos'}>
              <Input type="number" min={1} inputMode="numeric" autoFocus value={points} onChange={(e) => setPoints(e.target.value)} />
            </Field>
            <Field label="Motivo">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder={adjusting > 0 ? 'ex.: presente de aniversário' : 'ex.: lançado por engano'} />
            </Field>
          </div>
          <Alert>{error}</Alert>
          <div className="flex gap-2">
            <Button onClick={save} disabled={busy}>
              {busy ? 'Salvando…' : adjusting > 0 ? 'Dar pontos' : 'Tirar pontos'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setAdjusting(null);
                setError('');
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {d.entries.length === 0 ? (
        <p className="text-zinc-600">Ainda não juntou pontos. Eles entram quando o pedido é concluído e pago.</p>
      ) : (
        <ul className="divide-y divide-zinc-100">
          {d.entries.map((e) => (
            <li key={e.id} className="flex items-baseline gap-3 py-1.5">
              <span className="min-w-0 flex-1 break-words">{entryLabel(e)}</span>
              <span className="shrink-0 text-xs text-zinc-500">{day(e.createdAt)}</span>
              <span className={`w-16 shrink-0 text-right tabular-nums ${e.points > 0 ? 'text-emerald-700' : 'text-zinc-700'}`}>
                {e.points > 0 ? '+' : '−'}
                {Math.abs(e.points).toLocaleString('pt-BR')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
