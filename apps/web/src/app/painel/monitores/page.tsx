'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, Select } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';
import {
  approveDevice,
  DEVICE_STATION_LABEL,
  listDevices,
  revokeDevice,
  updateDevice,
  type DeviceStation,
  type KitchenDeviceRow,
} from '@/lib/kitchen';

const OPTIONS: DeviceStation[] = ['kitchen', 'kitchen2', 'bar', 'all'];

function seen(d: KitchenDeviceRow): { text: string; on: boolean } {
  if (!d.lastSeenAt) return { text: 'Ainda não abriu', on: false };
  const min = (Date.now() - new Date(d.lastSeenAt).getTime()) / 60_000;
  if (min < 2) return { text: 'Ligado agora', on: true };
  if (min < 60) return { text: `Visto há ${Math.round(min)} min`, on: false };
  return { text: `Visto ${new Date(d.lastSeenAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`, on: false };
}

/**
 * Monitores da cozinha (TV, tablet). A TV abre /monitor e mostra um código; aqui a loja digita o
 * código, dá um nome e escolhe o local (Cozinha, Bar…). A TV abre o monitor sozinha.
 */
export default function MonitorsPage() {
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [storeId, setStoreId] = useState('');
  const [list, setList] = useState<KitchenDeviceRow[] | null>(null);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [station, setStation] = useState<DeviceStation>('kitchen');
  const [saving, setSaving] = useState(false);
  const [origin, setOrigin] = useState('');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- endereço deste site, só no navegador
    setOrigin(window.location.origin);
    api<StoreSummary[]>('/stores')
      .then((l) => {
        const active = l.filter((s) => s.isActive);
        setStores(active);
        setStoreId(active[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  const load = useCallback(() => {
    if (!storeId) return;
    listDevices(storeId)
      .then(setList)
      .catch((e) => setError(e.message));
  }, [storeId]);
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setOk('');
    try {
      const d = await approveDevice(storeId, { code: code.replace(/\D/g, ''), name: name.trim() || DEVICE_STATION_LABEL[station], station });
      setOk(`"${d.name}" conectado. A TV abre o monitor sozinha em alguns segundos.`);
      setCode('');
      setName('');
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function change(d: KitchenDeviceRow, body: { name?: string; station?: DeviceStation }) {
    try {
      const n = await updateDevice(d.id, body);
      setList((l) => l?.map((x) => (x.id === d.id ? n : x)) ?? null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(d: KitchenDeviceRow) {
    if (!confirm(`Desconectar "${d.name}"? A TV volta para a tela do código.`)) return;
    try {
      await revokeDevice(d.id);
      setList((l) => l?.filter((x) => x.id !== d.id) ?? null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const digits = code.replace(/\D/g, '');
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-xl font-semibold md:text-2xl">Monitores</h1>
          <p className="text-sm text-zinc-500">TVs e tablets que mostram os pedidos na cozinha e no bar. Não precisam de login nem senha.</p>
        </div>
        {stores.length > 1 && (
          <Select value={storeId} onChange={(e) => setStoreId(e.target.value)} className="w-auto" aria-label="Loja">
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
      </header>

      <Card title="Conectar monitor">
        <p className="mb-4 text-sm text-zinc-600">
          Na TV ou no tablet, abra <strong className="select-all">{origin ? `${origin}/monitor` : '/monitor'}</strong>. Vai aparecer um código: digite aqui, dê um nome e escolha o local.
        </p>
        <form onSubmit={connect} className="grid gap-3 sm:grid-cols-[10rem_1fr_12rem_auto] sm:items-end">
          <Field label="Código da TV">
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, '').slice(0, 7))}
              inputMode="numeric"
              placeholder="000 000"
              className="font-mono text-lg tracking-widest"
              required
            />
          </Field>
          <Field label="Nome">
            <Input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="TV da cozinha" />
          </Field>
          <Field label="Local">
            <Select value={station} onChange={(e) => setStation(e.target.value as DeviceStation)}>
              {OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {DEVICE_STATION_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Button disabled={saving || digits.length !== 6 || !storeId}>{saving ? 'Conectando…' : 'Conectar'}</Button>
        </form>
        <p className="mt-3 text-xs text-zinc-500">O local define o que aparece na TV: cada categoria do cardápio vai para Cozinha, Cozinha 2 ou Bar (ajuste em Cardápio).</p>
      </Card>

      <Alert>{error}</Alert>
      <Alert kind="success">{ok}</Alert>

      <Card title="Monitores conectados">
        {!list ? (
          <p className="text-sm text-zinc-500">Carregando…</p>
        ) : !list.length ? (
          <p className="text-sm text-zinc-500">Nenhum monitor conectado ainda.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {list.map((d) => {
              const s = seen(d);
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-48 flex-1">
                    <Input
                      key={d.name}
                      defaultValue={d.name}
                      onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== d.name && change(d, { name: e.target.value })}
                      aria-label="Nome do monitor"
                    />
                  </div>
                  <Badge tone={s.on ? 'emerald' : 'zinc'}>{s.text}</Badge>
                  <Select value={d.station} onChange={(e) => change(d, { station: e.target.value as DeviceStation })} className="w-auto" aria-label="Local do monitor">
                    {OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {DEVICE_STATION_LABEL[o]}
                      </option>
                    ))}
                  </Select>
                  <Button variant="danger" className="px-3 py-1.5 text-sm" onClick={() => remove(d)}>
                    Desconectar
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
