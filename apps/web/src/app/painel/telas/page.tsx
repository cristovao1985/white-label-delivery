'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, Select, Switch } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';
import {
  approveDevice,
  DEVICE_KIND_LABEL,
  DEVICE_STATION_LABEL,
  listDevices,
  revokeDevice,
  updateDevice,
  type DeviceKind,
  type DeviceStation,
  type KitchenDeviceRow,
} from '@/lib/kitchen';
import { ROTATION_LABEL } from '@/lib/tv';

const OPTIONS: DeviceStation[] = ['kitchen', 'kitchen2', 'bar', 'all'];

function seen(d: KitchenDeviceRow): { text: string; on: boolean } {
  if (!d.lastSeenAt) return { text: 'Ainda não abriu', on: false };
  const min = (Date.now() - new Date(d.lastSeenAt).getTime()) / 60_000;
  if (min < 2) return { text: 'Ligado agora', on: true };
  if (min < 60) return { text: `Visto há ${Math.round(min)} min`, on: false };
  return { text: `Visto ${new Date(d.lastSeenAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`, on: false };
}

/**
 * Telas da loja: monitores da cozinha (TV, tablet), totens e a Oxe TV do salão. A tela abre /monitor,
 * /totem ou /tv e mostra um código; aqui a loja digita o código, dá um nome e escolhe o tipo e o local.
 */
export default function ScreensPage() {
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [storeId, setStoreId] = useState('');
  const [list, setList] = useState<KitchenDeviceRow[] | null>(null);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [station, setStation] = useState<DeviceStation>('kitchen');
  const [kind, setKind] = useState<DeviceKind>('kitchen');
  const [rotation, setRotation] = useState(0);
  /** nenhuma loja com alguma tela liberada pela plataforma */
  const [blocked, setBlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [origin, setOrigin] = useState('');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- endereço deste site, só no navegador
    setOrigin(window.location.origin);
    api<StoreSummary[]>('/stores')
      .then((l) => {
        // só lojas com algum tipo de tela liberado pela plataforma
        const active = l.filter((s) => s.isActive && (s.modules?.kds || s.modules?.totem || s.modules?.tv));
        setBlocked(!active.length);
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

  // tipos liberados na loja escolhida (a escolha cai no tipo liberado)
  const mods = stores.find((s) => s.id === storeId)?.modules;
  const kinds = ([['kitchen', mods?.kds], ['totem', mods?.totem], ['tv', mods?.tv]] as const).filter(([, on]) => on).map(([k]) => k as DeviceKind);
  const kindNow: DeviceKind = kinds.includes(kind) ? kind : (kinds[0] ?? 'kitchen');

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setOk('');
    try {
      const fallback = kindNow === 'totem' ? 'Totem' : kindNow === 'tv' ? 'TV do salão' : DEVICE_STATION_LABEL[station];
      const d = await approveDevice(storeId, { code: code.replace(/\D/g, ''), name: name.trim() || fallback, kind: kindNow, ...(kindNow === 'kitchen' ? { station } : {}), ...(kindNow === 'tv' ? { rotation } : {}) });
      setOk(`"${d.name}" conectado. A tela abre sozinha em alguns segundos.`);
      setCode('');
      setName('');
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function change(d: KitchenDeviceRow, body: { name?: string; station?: DeviceStation; rotation?: number; showReady?: boolean }) {
    try {
      const n = await updateDevice(d.id, body);
      setList((l) => l?.map((x) => (x.id === d.id ? n : x)) ?? null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(d: KitchenDeviceRow) {
    if (!confirm(`Desconectar "${d.name}"? A tela volta para o código.`)) return;
    try {
      await revokeDevice(d.id);
      setList((l) => l?.filter((x) => x.id !== d.id) ?? null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const digits = code.replace(/\D/g, '');
  if (blocked)
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-4">
        <h1 className="text-xl font-semibold md:text-2xl">Telas</h1>
        <Alert kind="info">O monitor da cozinha, o totem e a Oxe TV não estão liberados para a sua loja. Fale com o suporte para contratar.</Alert>
      </div>
    );

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-xl font-semibold md:text-2xl">Telas</h1>
          <p className="text-sm text-zinc-500">TVs da cozinha e do bar, totens e a TV do salão. Não precisam de login nem senha.</p>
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

      <Card title="Conectar tela">
        <p className="mb-4 text-sm text-zinc-600">
          {mods?.kds && <>Monitor da cozinha: na TV ou no tablet, abra <strong className="select-all">{origin}/monitor</strong>. </>}
          {mods?.totem && <>Totem: abra <strong className="select-all">{origin}/totem</strong>. </>}
          {mods?.tv && <>Oxe TV: abra <strong className="select-all">{origin}/tv</strong>. </>}
          Vai aparecer um código: digite aqui, dê um nome e escolha o tipo.
        </p>
        {(mods?.totem || mods?.tv) && (
          <p className="mb-4 rounded-xl bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
            Totem ou Oxe TV em tablet ou TV box Android: instale o aplicativo. No aparelho, abra <strong className="select-all">{origin}/totem.apk</strong> no navegador ou no Downloader, ou{' '}
            <a href="/totem.apk" download className="font-medium text-brand underline">
              baixe aqui
            </a>
            . Ele abre em tela cheia e mostra o código.
          </p>
        )}
        <form onSubmit={connect} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] lg:items-end [&_label]:min-w-0">
          <Field label="Código da tela">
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
          <Field label="Tipo">
            <Select value={kindNow} onChange={(e) => setKind(e.target.value as DeviceKind)}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {DEVICE_KIND_LABEL[k]}
                </option>
              ))}
            </Select>
          </Field>
          {kindNow === 'kitchen' ? (
          <Field label="Local">
            <Select value={station} onChange={(e) => setStation(e.target.value as DeviceStation)}>
              {OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {DEVICE_STATION_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
          ) : kindNow === 'tv' ? (
            <Field label="Posição da TV">
              <Select value={rotation} onChange={(e) => setRotation(Number(e.target.value))}>
                {[0, 90, 270].map((r) => (
                  <option key={r} value={r}>
                    {ROTATION_LABEL[r]}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <p className="self-end pb-2.5 text-sm text-zinc-600">O totem mostra o cardápio inteiro: o cliente escolhe <strong>Comer aqui</strong> ou <strong>Para levar</strong>.</p>
          )}
          <div className="sm:col-span-2 lg:col-span-4">
            <Button disabled={saving || digits.length !== 6 || !storeId}>{saving ? 'Conectando…' : 'Conectar'}</Button>
          </div>
        </form>
        <p className="mt-3 text-xs text-zinc-500">
          Monitor: o local define o que aparece na TV (cada categoria do cardápio vai para Cozinha, Cozinha 2 ou Bar / Balcão, em Cardápio). Totem: o cliente faz o pedido
          sozinho e paga no caixa. Oxe TV: monte o que passa no menu Oxe TV.
        </p>
      </Card>

      <Alert>{error}</Alert>
      <Alert kind="success">{ok}</Alert>

      <Card title="Telas conectadas">
        {!list ? (
          <p className="text-sm text-zinc-500">Carregando…</p>
        ) : !list.length ? (
          <p className="text-sm text-zinc-500">Nenhuma tela conectada ainda.</p>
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
                      aria-label="Nome da tela"
                    />
                  </div>
                  <Badge tone={d.kind === 'kitchen' ? 'zinc' : 'brand'}>{d.kind === 'totem' ? 'Totem' : d.kind === 'tv' ? 'Oxe TV' : 'Monitor'}</Badge>
                  <Badge tone={s.on ? 'emerald' : 'zinc'}>{s.text}</Badge>
                  {d.kind !== 'kitchen' && (
                    <span className="flex items-center gap-2 text-sm text-zinc-700">
                      <Switch label={`Mostrar pedidos prontos em ${d.name}`} checked={d.showReady} onChange={(v) => change(d, { showReady: v })} /> Pedidos prontos
                    </span>
                  )}
                  {d.kind === 'tv' && (
                    <Select value={d.rotation} onChange={(e) => change(d, { rotation: Number(e.target.value) })} className="w-auto" aria-label="Posição da TV">
                      {[0, 90, 270].map((r) => (
                        <option key={r} value={r}>
                          {ROTATION_LABEL[r]}
                        </option>
                      ))}
                    </Select>
                  )}
                  {d.kind === 'kitchen' && (
                  <Select value={d.station} onChange={(e) => change(d, { station: e.target.value as DeviceStation })} className="w-auto" aria-label="Local do monitor">
                    {OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {DEVICE_STATION_LABEL[o]}
                      </option>
                    ))}
                  </Select>
                  )}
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
