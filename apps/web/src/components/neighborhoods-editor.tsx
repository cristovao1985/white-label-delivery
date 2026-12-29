'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { CityNeighborhoods } from '@/components/city-neighborhoods';
import { Alert, Button, Card, Field, Input, Switch } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL, type Neighborhood } from '@/lib/api';
import { parseMoney } from '@/lib/menu-sheet';
import { byName, fold } from '@/lib/text';

/** Entrou pela lista da cidade e a loja ainda não disse quanto cobra. */
const noFee = (n: Neighborhood) => !n.isActive && n.feeCents === 0;

const EMPTY = { name: '', city: '', fee: '', minOrder: '', extraTimeMin: '0' };

export function NeighborhoodsEditor({ storeId, defaultCity, state }: { storeId: string; defaultCity: string; state: string }) {
  const [items, setItems] = useState<Neighborhood[]>([]);
  const [form, setForm] = useState({ ...EMPTY, city: defaultCity });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [searching, setSearching] = useState(false);
  const [marked, setMarked] = useState<string[]>([]);
  const [fee, setFee] = useState('');
  const [listError, setListError] = useState('');
  const [saving, setSaving] = useState(false);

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
        setItems((list) => [...list, row].sort(byName));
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
    if (noFee(n) && !confirm(`${n.name} está sem taxa. Ativar com entrega grátis?\n\nPara cobrar, cancele e defina a taxa antes.`)) return;
    setListError('');
    try {
      const row = await api<Neighborhood>(`/stores/${storeId}/neighborhoods/${n.id}`, { method: 'PATCH', json: { isActive: !n.isActive } });
      setItems((list) => list.map((x) => (x.id === n.id ? row : x)));
    } catch (e) {
      setListError((e as Error).message);
    }
  }

  /** Mesma taxa em todos os marcados; quem estava desativado passa a atender. */
  async function applyFee(e: FormEvent) {
    e.preventDefault();
    const cents = parseMoney(fee);
    if (cents == null) return setListError('Informe a taxa. Exemplo: 5,00 (ou 0 para entrega grátis)');
    setListError('');
    setSaving(true);
    try {
      await api(`/stores/${storeId}/neighborhoods/batch`, { method: 'PUT', json: { ids: marked, feeCents: cents } });
      setItems(await api<Neighborhood[]>(`/stores/${storeId}/neighborhoods`));
      setMarked([]);
      setFee('');
    } catch (err) {
      setListError((err as Error).message);
    }
    setSaving(false);
  }

  async function remove(n: Neighborhood) {
    if (!confirm(`Remover o bairro ${n.name}?`)) return;
    await api(`/stores/${storeId}/neighborhoods/${n.id}`, { method: 'DELETE' });
    setItems((list) => list.filter((x) => x.id !== n.id));
    setMarked((m) => m.filter((x) => x !== n.id));
  }

  const visible = items.filter((n) => fold(n.name).includes(fold(filter)));
  const pending = items.filter(noFee);
  const allMarked = visible.length > 0 && visible.every((n) => marked.includes(n.id));

  return (
    <div className="flex flex-col gap-6">
      {searching ? (
        <CitySearch
          storeId={storeId}
          city={defaultCity}
          state={state}
          existing={items}
          onClose={() => setSearching(false)}
          onAdded={(list) => {
            setItems(list);
            setSearching(false);
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="min-w-0 text-sm">
            <h2 className="text-base font-semibold text-zinc-900">Cadastrar vários de uma vez</h2>
            <p className="text-zinc-600">Veja os bairros de {defaultCity}, marque onde você entrega e ponha uma taxa só para todos.</p>
          </div>
          <Button type="button" onClick={() => setSearching(true)}>
            Buscar bairros da cidade
          </Button>
        </div>
      )}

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
        {pending.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>
              {pending.length === 1 ? '1 bairro está sem taxa e ainda não aparece' : `${pending.length} bairros estão sem taxa e ainda não aparecem`} para o cliente.
            </span>
            <button type="button" className="font-medium underline underline-offset-2" onClick={() => setMarked(pending.map((n) => n.id))}>
              {pending.length === 1 ? 'Marcar para definir a taxa' : 'Marcar todos para definir a taxa'}
            </button>
          </div>
        )}
        {marked.length > 0 && (
          <form onSubmit={applyFee} className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-zinc-50 p-3 text-sm ring-1 ring-zinc-200">
            <span className="font-medium">{marked.length === 1 ? '1 marcado' : `${marked.length} marcados`}</span>
            <label className="flex items-center gap-2">
              Taxa (R$)
              <Input inputMode="decimal" placeholder="0,00" value={fee} onChange={(e) => setFee(e.target.value)} className="w-24" />
            </label>
            <Button disabled={saving}>{saving ? 'Salvando…' : 'Aplicar e ativar'}</Button>
            <Button type="button" variant="ghost" onClick={() => setMarked([])}>
              Desmarcar
            </Button>
          </form>
        )}
        {listError && (
          <div className="mb-3">
            <Alert>{listError}</Alert>
          </div>
        )}
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-zinc-500">
            <tr>
              <th className="w-8 py-2 pr-3">
                <input
                  type="checkbox"
                  aria-label="Marcar todos os bairros da lista"
                  className="h-4 w-4 accent-zinc-900 align-middle"
                  checked={allMarked}
                  disabled={!visible.length}
                  onChange={() => setMarked(allMarked ? [] : visible.map((n) => n.id))}
                />
              </th>
              <th className="w-14 pr-3 font-medium">Ativo</th>
              <th className="py-2 pr-3 font-medium">Bairro</th>
              <th className="hidden pr-3 font-medium sm:table-cell">Cidade</th>
              <th className="font-medium">Taxa</th>
              <th className="hidden font-medium sm:table-cell">Mínimo</th>
              <th className="hidden font-medium sm:table-cell">+ min</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {visible.map((n) => (
              <tr key={n.id} className={n.isActive ? '' : 'text-zinc-500'}>
                <td className="py-2 pr-3">
                  <input
                    type="checkbox"
                    aria-label={`Marcar ${n.name}`}
                    className="h-4 w-4 accent-zinc-900 align-middle"
                    checked={marked.includes(n.id)}
                    onChange={() => setMarked((m) => (m.includes(n.id) ? m.filter((x) => x !== n.id) : [...m, n.id]))}
                  />
                </td>
                <td className="pr-3">
                  <span className="flex">
                    <Switch checked={n.isActive} onChange={() => toggle(n)} label={n.isActive ? `Desativar ${n.name}` : `Ativar ${n.name}`} />
                  </span>
                </td>
                <td className="py-2 pr-3 font-medium">{n.name}</td>
                <td className="hidden pr-3 sm:table-cell">{n.city}</td>
                <td className="whitespace-nowrap pr-3">{noFee(n) ? <span className="text-amber-800">Sem taxa</span> : n.feeCents === 0 ? 'Grátis' : formatBRL(n.feeCents)}</td>
                <td className="hidden sm:table-cell">{n.minOrderCents != null ? formatBRL(n.minOrderCents) : '—'}</td>
                <td className="hidden sm:table-cell">{n.extraTimeMin || '—'}</td>
                <td className="py-1">
                  <div className="flex flex-col justify-end gap-1 sm:flex-row">
                  <Button variant="ghost" className="px-2 py-1 sm:px-4" onClick={() => edit(n)}>
                    Editar
                  </Button>
                  <Button variant="danger" className="px-2 py-1 sm:px-4" onClick={() => remove(n)}>
                    Remover
                  </Button>
                  </div>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={8} className="py-4 text-center text-zinc-500">
                  {items.length ? 'Nenhum bairro com esse nome.' : 'Nenhum bairro cadastrado.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </Card>
    </div>
  );
}

/** Lista da cidade para marcar, com uma taxa só para todos. Sem taxa, entram desativados. */
function CitySearch({
  storeId,
  city: initialCity,
  state,
  existing,
  onClose,
  onAdded,
}: {
  storeId: string;
  city: string;
  state: string;
  existing: Neighborhood[];
  onClose: () => void;
  onAdded: (list: Neighborhood[]) => void;
}) {
  const [city, setCity] = useState(initialCity);
  const [names, setNames] = useState<string[]>([]);
  const [fee, setFee] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cents = parseMoney(fee);

  async function add() {
    if (cents === null) return setError('Taxa inválida. Exemplo: 5,00');
    setError('');
    setBusy(true);
    try {
      await api(`/stores/${storeId}/neighborhoods/batch`, { method: 'POST', json: { city: city.trim(), names, feeCents: cents ?? null } });
      onAdded(await api<Neighborhood[]>(`/stores/${storeId}/neighborhoods`));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Card title="Buscar bairros da cidade">
      <div className="flex flex-col gap-4">
        <Field label={`Cidade (${state})`} className="sm:max-w-xs">
          <Input
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setNames([]);
            }}
          />
        </Field>
        <CityNeighborhoods city={city} state={state} value={names} onChange={setNames} exclude={existing.filter((n) => fold(n.city.trim()) === fold(city.trim())).map((n) => n.name)} />
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Taxa para os marcados (R$)" className="w-48">
            <Input inputMode="decimal" placeholder="ex.: 5,00" value={fee} onChange={(e) => setFee(e.target.value)} />
          </Field>
          <Button type="button" onClick={add} disabled={busy || !names.length || city.trim().length < 2}>
            {busy ? 'Salvando…' : names.length ? `Adicionar ${names.length} ${names.length === 1 ? 'bairro' : 'bairros'}` : 'Adicionar bairros'}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
        <p className="text-xs text-zinc-500">
          {cents === 0 ? 'Com taxa 0, a entrega nesses bairros será grátis.' : 'Sem taxa, os bairros entram desativados até você definir o valor. Depois dá para mudar a taxa de cada um.'}
        </p>
        {error && <Alert>{error}</Alert>}
      </div>
    </Card>
  );
}
