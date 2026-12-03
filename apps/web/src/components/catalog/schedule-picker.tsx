'use client';

import { useEffect, useState } from 'react';
import { PUBLIC_API_URL } from '@/lib/catalog';

export interface SlotDay {
  date: string;
  /** "Hoje", "Amanhã", "sáb., 06/12" */
  label: string;
  times: { at: string; label: string }[];
}

const selectCls = 'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand';

/** Dia e horário do pedido agendado (a API devolve só os horários em que a loja consegue atender). */
export function SchedulePicker({
  tenantKey,
  storeSlug,
  type,
  value,
  onChange,
}: {
  tenantKey: string;
  storeSlug: string;
  type: string;
  /** horário escolhido (ISO) ou '' */
  value: string;
  onChange: (at: string, label: string) => void;
}) {
  const [loaded, setLoaded] = useState<{ type: string; days: SlotDay[] } | null>(null);
  const [day, setDay] = useState('');

  useEffect(() => {
    let alive = true;
    fetch(`${PUBLIC_API_URL}/public/catalog/${tenantKey}/stores/${storeSlug}/slots?type=${type}`)
      .then((r) => (r.ok ? r.json() : { days: [] }))
      .catch(() => ({ days: [] }))
      .then((d: { days: SlotDay[] }) => alive && setLoaded({ type, days: d.days }));
    return () => {
      alive = false;
    };
  }, [tenantKey, storeSlug, type]);

  const days = loaded?.type === type ? loaded.days : null;
  if (!days) return <p className="text-sm text-zinc-500">Buscando horários…</p>;
  if (!days.length) return <p className="text-sm text-amber-700">Não há horários para agendar nos próximos dias.</p>;

  const current = days.find((d) => d.date === day) ?? days.find((d) => d.times.some((t) => t.at === value)) ?? days[0];
  const label = (at: string) => {
    const t = current.times.find((x) => x.at === at);
    return t ? `${current.label}, ${t.label}` : '';
  };

  return (
    <div className="grid grid-cols-2 gap-3">
      <select
        aria-label="Dia"
        value={current.date}
        onChange={(e) => {
          setDay(e.target.value);
          onChange('', '');
        }}
        className={selectCls}
      >
        {days.map((d) => (
          <option key={d.date} value={d.date}>
            {d.label}
          </option>
        ))}
      </select>
      <select aria-label="Horário" required value={current.times.some((t) => t.at === value) ? value : ''} onChange={(e) => onChange(e.target.value, label(e.target.value))} className={selectCls}>
        <option value="">Horário…</option>
        {current.times.map((t) => (
          <option key={t.at} value={t.at}>
            {t.label}
          </option>
        ))}
      </select>
    </div>
  );
}
