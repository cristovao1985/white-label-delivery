'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL, type Neighborhood } from '@/lib/api';

const EMPTY = { name: '', city: '', fee: '', minOrder: '', extraTimeMin: '0' };

export function NeighborhoodsEditor({ storeId, defaultCity }: { storeId: string; defaultCity: string }) {
  const [items, setItems] = useState<Neighborhood[]>([]);
  const [form, setForm] = useState({ ...EMPTY, city: defaultCity });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');

  useEffect(() => {
    api<Neighborhood[]>(`/stores/${storeId}/neighborhoods`).then(setItems).catch((e) => setError(e.message));
  }, [storeId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const body = {
      name: form.name.trim(),
      city: form.city.trim(),
      feeCents: parseBRL(form.fee),
      minOrderCents: form.minOrder ? parseBRL(form.minOrder) : null,
      extraTimeMin: Number(form.extraTimeMin) || 0,
    };
    try {
      if (editingId) {
        const row = await api<Neighborhood>(`/stores/${storeId}/neighborhoods/${editingId}`, { method: 'PATCH', json: body });
        setItems((list) => list.map((n) => (n.id === editingId ? row : n)));
      } else {
        const row = await api<Neighborhood>(`/stores/${storeId}/neighborhoods`, { method: 'POST', json: body });
        setItems((list) => [...list, row].sort((a, b) => a.name.localeCompare(b.name)));
      }
      setForm({ ...EMPTY, city: form.city });
      setEditingId(null);
    } catch (err) {
      const e = err as Error & { status?: number };
      setError(e.status === 409 ? 'Este bairro já está cadastrado nesta cidade' : e.message);
    }
  }

  function edit(n: Neighborhood) {
    setEditingId(n.id);
    setForm({
      name: n.name,
      city: n.city,
      fee: centsToInput(n.feeCents),
      minOrder: centsToInput(n.minOrderCents),
      extraTimeMin: String(n.extraTimeMin),
    });
  }

  async function toggle(n: Neighborhood) {
    const row = await api<Neighborhood>(`/stores/${storeId}/neighborhoods/${n.id}`, {
      method: 'PATCH',
      json: { isActive: !n.isActive },
    });
    setItems((list) => list.map((x) => (x.id === n.id ? row : x)));
  }

  async function remove(n: Neighborhood) {
    if (!confirm(`Remover o bairro ${n.name}?`)) return;
    await api(`/stores/${storeId}/neighborhoods/${n.id}`, { method: 'DELETE' });
    setItems((list) => list.filter((x) => x.id !== n.id));
  }

  const visible = items.filter((n) => n.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="flex flex-col gap-6">
      <Card title={editingId ? 'Editar bairro' : 'Adicionar bairro'}>
        <form onSubmit={submit} className="grid items-end gap-3 sm:grid-cols-6">
          <Field label="Bairro" className="sm:col-span-2">
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Cidade" className="sm:col-span-2">
            <Input required value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </Field>
          <Field label="Taxa (R$)">
            <Input required inputMode="decimal" placeholder="0,00" value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} />
          </Field>
          <Field label="Pedido mín. (R$)" hint="opcional">
            <Input inputMode="decimal" value={form.minOrder} onChange={(e) => setForm({ ...form, minOrder: e.target.value })} />
          </Field>
          <Field label="+ minutos" hint="soma ao tempo de entrega">
            <Input type="number" min={0} value={form.extraTimeMin} onChange={(e) => setForm({ ...form, extraTimeMin: e.target.value })} />
          </Field>
          <div className="flex gap-2 sm:col-span-5">
            <Button>{editingId ? 'Salvar' : 'Adicionar'}</Button>
            {editingId && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditingId(null);
                  setForm({ ...EMPTY, city: form.city });
                }}
              >
                Cancelar
              </Button>
            )}
          </div>
        </form>
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      </Card>

      <Card
        title={`Bairros atendidos (${items.length})`}
        actions={<Input placeholder="Buscar…" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-48 py-1" />}
      >
        <table className="w-full text-sm">
          <thead className="text-left text-zinc-500">
            <tr>
              <th className="py-2 font-medium">Bairro</th>
              <th className="font-medium">Cidade</th>
              <th className="font-medium">Taxa</th>
              <th className="font-medium">Mínimo</th>
              <th className="font-medium">+ min</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {visible.map((n) => (
              <tr key={n.id} className={n.isActive ? '' : 'text-zinc-400'}>
                <td className="py-2 font-medium">{n.name}</td>
                <td>{n.city}</td>
                <td>{n.feeCents === 0 ? 'Grátis' : formatBRL(n.feeCents)}</td>
                <td>{n.minOrderCents != null ? formatBRL(n.minOrderCents) : '—'}</td>
                <td>{n.extraTimeMin || '—'}</td>
                <td className="flex justify-end gap-1 py-1">
                  <Button variant="ghost" className="py-1" onClick={() => toggle(n)}>
                    {n.isActive ? 'Desativar' : 'Ativar'}
                  </Button>
                  <Button variant="ghost" className="py-1" onClick={() => edit(n)}>
                    Editar
                  </Button>
                  <Button variant="danger" className="py-1" onClick={() => remove(n)}>
                    Remover
                  </Button>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="py-4 text-center text-zinc-400">
                  Nenhum bairro cadastrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
