'use client';

import { useState } from 'react';
import { Alert, Button, Card, Checkbox, Field, Input } from '@/components/ui';
import { api, type OpeningHour, type SpecialHour } from '@/lib/api';

const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export function OpeningHoursEditor({
  storeId,
  initialHours,
  initialSpecial,
}: {
  storeId: string;
  initialHours: OpeningHour[];
  initialSpecial: SpecialHour[];
}) {
  const [hours, setHours] = useState<OpeningHour[]>(initialHours);
  const [special, setSpecial] = useState<SpecialHour[]>(initialSpecial);
  const [msg, setMsg] = useState({ error: '', ok: '' });
  const [newSpecial, setNewSpecial] = useState({ date: '', isClosed: true, opensAt: '', closesAt: '', note: '' });

  const update = (i: number, patch: Partial<OpeningHour>) => setHours((h) => h.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  function copyToAll(weekday: number) {
    const shifts = hours.filter((h) => h.weekday === weekday);
    setHours(DAYS.flatMap((_, d) => shifts.map((s) => ({ ...s, weekday: d }))));
  }

  async function save() {
    setMsg({ error: '', ok: '' });
    try {
      const saved = await api<OpeningHour[]>(`/stores/${storeId}/opening-hours`, { method: 'PUT', json: { hours } });
      setHours(saved);
      setMsg({ error: '', ok: 'Horários salvos!' });
    } catch (e) {
      setMsg({ error: (e as Error).message, ok: '' });
    }
  }

  async function addSpecial() {
    setMsg({ error: '', ok: '' });
    try {
      const body = {
        date: newSpecial.date,
        isClosed: newSpecial.isClosed,
        ...(newSpecial.isClosed ? {} : { opensAt: newSpecial.opensAt, closesAt: newSpecial.closesAt }),
        ...(newSpecial.note ? { note: newSpecial.note } : {}),
      };
      setSpecial(await api<SpecialHour[]>(`/stores/${storeId}/special-hours`, { method: 'PUT', json: body }));
      setNewSpecial({ date: '', isClosed: true, opensAt: '', closesAt: '', note: '' });
    } catch (e) {
      setMsg({ error: (e as Error).message, ok: '' });
    }
  }

  async function removeSpecial(date: string) {
    await api(`/stores/${storeId}/special-hours/${date}`, { method: 'DELETE' });
    setSpecial((s) => s.filter((x) => x.date !== date));
  }

  return (
    <div className="flex flex-col gap-6">
      <Card title="Horário semanal" actions={<Button onClick={save}>Salvar horários</Button>}>
        <p className="mb-4 text-sm text-zinc-500">
          Um dia pode ter vários turnos (ex.: almoço e jantar). Se o fechamento for menor que a abertura (ex.: 18:00 → 02:00), o turno
          vira a meia-noite.
        </p>
        <div className="divide-y divide-zinc-100">
          {DAYS.map((day, d) => {
            const shifts = hours.map((h, i) => ({ ...h, i })).filter((h) => h.weekday === d);
            return (
              <div key={d} className="flex flex-wrap items-center gap-3 py-3">
                <span className="w-24 text-sm font-medium">{day}</span>
                {shifts.length === 0 && <span className="text-sm text-zinc-400">Fechado</span>}
                {shifts.map((s) => (
                  <span key={s.i} className="flex items-center gap-1 rounded-lg bg-zinc-50 p-1">
                    <Input type="time" value={s.opensAt} onChange={(e) => update(s.i, { opensAt: e.target.value })} className="py-1" />
                    <span className="text-zinc-400">–</span>
                    <Input type="time" value={s.closesAt} onChange={(e) => update(s.i, { closesAt: e.target.value })} className="py-1" />
                    <button
                      aria-label="Remover turno"
                      onClick={() => setHours((h) => h.filter((_, j) => j !== s.i))}
                      className="px-2 text-zinc-400 hover:text-red-600"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <button
                  onClick={() => setHours((h) => [...h, { weekday: d, opensAt: '18:00', closesAt: '23:00' }])}
                  className="text-sm text-brand hover:underline"
                >
                  + turno
                </button>
                {shifts.length > 0 && (
                  <button onClick={() => copyToAll(d)} className="ml-auto text-xs text-zinc-500 hover:underline">
                    copiar para todos os dias
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Alert>{msg.error}</Alert>
      <Alert kind="success">{msg.ok}</Alert>

      <Card title="Feriados e horários especiais">
        <div className="mb-4 grid items-end gap-3 sm:grid-cols-6">
          <Field label="Data" className="sm:col-span-2">
            <Input type="date" value={newSpecial.date} onChange={(e) => setNewSpecial({ ...newSpecial, date: e.target.value })} />
          </Field>
          <div className="pb-2 sm:col-span-1">
            <Checkbox
              label="Fechado"
              checked={newSpecial.isClosed}
              onChange={(e) => setNewSpecial({ ...newSpecial, isClosed: e.target.checked })}
            />
          </div>
          {!newSpecial.isClosed && (
            <>
              <Field label="Abre">
                <Input type="time" value={newSpecial.opensAt} onChange={(e) => setNewSpecial({ ...newSpecial, opensAt: e.target.value })} />
              </Field>
              <Field label="Fecha">
                <Input type="time" value={newSpecial.closesAt} onChange={(e) => setNewSpecial({ ...newSpecial, closesAt: e.target.value })} />
              </Field>
            </>
          )}
          <Field label="Observação" className="sm:col-span-2">
            <Input value={newSpecial.note} onChange={(e) => setNewSpecial({ ...newSpecial, note: e.target.value })} placeholder="Natal" />
          </Field>
          <Button variant="ghost" onClick={addSpecial} disabled={!newSpecial.date}>
            Adicionar
          </Button>
        </div>
        <ul className="divide-y divide-zinc-100 text-sm">
          {special.map((s) => (
            <li key={s.date} className="flex items-center gap-4 py-2">
              <span className="w-28 font-medium">{new Date(`${s.date}T12:00:00`).toLocaleDateString('pt-BR')}</span>
              <span>{s.isClosed ? 'Fechado' : `${s.opensAt} – ${s.closesAt}`}</span>
              <span className="text-zinc-500">{s.note}</span>
              <Button variant="danger" className="ml-auto" onClick={() => removeSpecial(s.date)}>
                Remover
              </Button>
            </li>
          ))}
          {special.length === 0 && <li className="py-2 text-zinc-400">Nenhuma exceção cadastrada.</li>}
        </ul>
      </Card>
    </div>
  );
}
