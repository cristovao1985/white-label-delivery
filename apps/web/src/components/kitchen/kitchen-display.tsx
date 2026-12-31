'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type StoreSummary } from '@/lib/api';
import { CHANNEL, subscribeOrders, subscribeStream } from '@/lib/orders';
import { isSoundReady, playOrderSound, setStoreSounds, storeSound, unlockSound, type AlertSound } from '@/lib/order-sound';
import {
  DEVICE_STATION_LABEL,
  deviceMark,
  deviceOrders,
  DeviceUnauthorized,
  doneFor,
  itemsFor,
  loadKitchen,
  markKitchen,
  STATION_LABEL,
  STATIONS,
  type DeviceInfo,
  type KitchenOrder,
  type KitchenStation,
} from '@/lib/kitchen';
import { useRole } from '@/lib/permissions';
import { qtyLabel } from '@/lib/weight';

type View = KitchenStation | 'all';

const KEY_STORE = 'dwl.kds.store';
const KEY_VIEW = 'dwl.kds.station';
const KEY_TIMES = 'dwl.kds.times';

const read = (k: string) => (typeof window === 'undefined' ? null : localStorage.getItem(k));

/** minutos para o card ficar amarelo e vermelho (guardado neste aparelho) */
function loadTimes() {
  try {
    const t = JSON.parse(read(KEY_TIMES) ?? '');
    if (t.warn > 0 && t.late > t.warn) return t as { warn: number; late: number };
  } catch {
    // padrão
  }
  return { warn: 10, late: 20 };
}

const since = (o: KitchenOrder) => new Date(o.kitchenSince ?? o.preparingAt ?? o.placedAt).getTime();

function elapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  if (m >= 60) return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function typeLabel(o: KitchenOrder) {
  if (o.type === 'dine_in') return o.tableLabel ? `Mesa ${o.tableLabel}` : 'No local';
  return o.type === 'delivery' ? 'Entrega' : 'Retirada';
}

/** Mantém a tela ligada enquanto o monitor está aberto (TV box, tablet). */
function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }).wakeLock;
    if (!wl) return;
    let s: Sentinel | null = null;
    const ask = () => {
      if (document.visibilityState === 'visible') wl.request('screen').then((x) => (s = x)).catch(() => {});
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      document.removeEventListener('visibilitychange', ask);
      s?.release().catch(() => {});
    };
  }, []);
}

/**
 * Monitor da cozinha. Sem `device`: usuário do painel (escolhe loja e tela).
 * Com `device`: aparelho conectado por código (loja e tela definidas no painel).
 */
export function KitchenDisplay({ device }: { device?: { token: string; onDisconnected: () => void } } = {}) {
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [view, setView] = useState<View>('all');
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [times, setTimes] = useState({ warn: 10, late: 20 });
  const [settings, setSettings] = useState(false);
  const role = useRole();
  const canManage = !device && (role === 'owner' || role === 'manager');
  const [sound, setSound] = useState(false);
  /** itens riscados neste aparelho (conferência do cozinheiro) */
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ id: string; number: number } | null>(null);
  const seen = useRef<Map<string, number> | null>(null);
  useWakeLock();

  // escolhas deste aparelho (lidas depois de montar, para a página do servidor bater com a do navegador)
  useEffect(() => {
    if (device) return;
    const v = read(KEY_VIEW) as View | null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- preferência guardada no aparelho
    if (v && (v === 'all' || STATIONS.includes(v as KitchenStation))) setView(v);
    setTimes(loadTimes());
  }, [device]);

  useEffect(() => {
    if (device) return;
    api<StoreSummary[]>('/stores')
      .then((list) => {
        // só lojas com o monitor da cozinha liberado pela plataforma
        const active = list.filter((s) => s.isActive && s.modules?.kds);
        if (!active.length) setError('O monitor da cozinha não está liberado para a sua loja. Fale com o suporte para contratar.');
        setStoreSounds(active);
        setStores(active);
        const saved = read(KEY_STORE);
        setStoreId(active.find((s) => s.id === saved)?.id ?? active[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, [device]);

  const reload = useCallback(async () => {
    try {
      if (device) {
        const r = await deviceOrders(device.token);
        setInfo(r.device);
        setView(r.device.station);
        setStoreId(r.device.storeId);
        setOrders(r.orders);
      } else {
        if (!storeId) return;
        setOrders(await loadKitchen(storeId));
      }
      setLoaded(true);
      setError('');
    } catch (e) {
      if (e instanceof DeviceUnauthorized) device?.onDisconnected();
      else setError((e as Error).message);
    }
  }, [storeId, device]);

  // tempo real: recarrega a cada aviso (com um respiro, para juntar vários avisos seguidos)
  const key = device ? device.token : storeId;
  useEffect(() => {
    if (!key) return;
    seen.current = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(reload, 250);
    };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- primeira carga ao trocar de loja
    reload();
    const stop = device
      ? subscribeStream('/kds/stream', () => `Device ${device.token}`, { onEvent: soon, onStatus: setLive, onUnauthorized: device.onDisconnected })
      : subscribeOrders(key, { onEvent: soon, onStatus: setLive });
    // aparelho: confere mais vezes (troca de tela feita no painel e desconexão)
    const poll = setInterval(reload, device ? 15_000 : 30_000);
    return () => {
      stop();
      clearInterval(poll);
      if (timer) clearTimeout(timer);
    };
  }, [key, device, reload]);

  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
      // o navegador pode suspender o som (aba em segundo plano): pede o toque de novo
      setSound(isSoundReady());
    }, 1000);
    return () => clearInterval(t);
  }, []);

  // o navegador só toca som depois de um toque na tela
  useEffect(() => {
    const on = () => unlockSound().then(setSound);
    on();
    window.addEventListener('pointerdown', on);
    window.addEventListener('keydown', on);
    return () => {
      window.removeEventListener('pointerdown', on);
      window.removeEventListener('keydown', on);
    };
  }, []);

  const queue = useMemo(
    () => orders.filter((o) => o.status === 'preparing' && itemsFor(o, view).length > 0 && !doneFor(o, view)),
    [orders, view],
  );
  const recent = useMemo(
    () =>
      orders
        .filter((o) => itemsFor(o, view).length > 0 && doneFor(o, view))
        .sort((a, b) => (doneAt(b, view) ?? '').localeCompare(doneAt(a, view) ?? ''))
        .slice(0, 8),
    [orders, view],
  );

  // pedido novo nesta tela: toca o som da loja (não na primeira carga)
  useEffect(() => {
    if (!loaded) return;
    // quantos itens faltam em cada pedido: entrou pedido ou somaram itens, toca
    const ids = new Map(queue.map((o) => [o.id, itemsFor(o, view).reduce((n, i) => n + i.quantity, 0)]));
    // som sempre ligado no monitor (não segue o "som desligado" do quadro)
    if (seen.current && [...ids].some(([id, n]) => n > (seen.current!.get(id) ?? 0)) && isSoundReady()) playOrderSound((info?.alertSound as AlertSound) ?? storeSound(storeId).sound);
    seen.current = ids;
  }, [queue, loaded, storeId, info, view]);

  const counts = useMemo(() => {
    const c: Record<View, number> = { all: 0, kitchen: 0, kitchen2: 0, grill: 0, bar: 0 };
    for (const o of orders) {
      if (o.status !== 'preparing') continue;
      for (const v of ['all', ...STATIONS] as View[]) if (itemsFor(o, v).length && !doneFor(o, v)) c[v]++;
    }
    return c;
  }, [orders]);

  async function mark(o: KitchenOrder, done: boolean) {
    setBusy(o.id);
    try {
      if (device) await deviceMark(device.token, o.id, done);
      else await markKitchen(o.id, view, done);
      if (done) setUndo({ id: o.id, number: o.number });
      else setUndo(null);
      await reload();
    } catch (e) {
      if (e instanceof DeviceUnauthorized) device?.onDisconnected();
      else setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(t);
  }, [undo]);

  const chooseView = (v: View) => {
    setView(v);
    localStorage.setItem(KEY_VIEW, v);
    seen.current = null;
  };

  const store = stores?.find((s) => s.id === storeId);
  const color = (o: KitchenOrder) => {
    const min = (now - since(o)) / 60_000;
    return min >= times.late ? 'bg-red-600' : min >= times.warn ? 'bg-amber-500' : 'bg-emerald-600';
  };

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100">
      {!sound && (
        // o som do monitor não pode ficar desligado: o navegador só libera depois de um toque
        <button
          type="button"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-zinc-950/95 text-center"
          aria-label="Ativar o som do monitor"
        >
          <span className="text-7xl">🔔</span>
          <span className="text-3xl font-bold">Toque na tela para ativar o som</span>
          <span className="max-w-md text-zinc-400">O monitor avisa com som a cada pedido novo. O navegador só libera o som depois de um toque.</span>
        </button>
      )}
      {/* barra do topo */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-white/10 bg-zinc-900 px-4 py-3">
        {!device && (
          <Link href="/painel/pedidos" className="rounded-lg px-2 py-1 text-sm text-zinc-400 hover:bg-white/10 hover:text-white" title="Voltar ao painel">
            ← Painel
          </Link>
        )}
        <div className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${live ? 'bg-emerald-400' : 'bg-red-500'}`} />
          <span className="font-semibold">Monitor da cozinha</span>
          {device ? (
            info && (
              <span className="text-zinc-400">
                · {info.storeName} · {info.name}
              </span>
            )
          ) : stores && stores.length > 1 ? (
            <select
              value={storeId}
              onChange={(e) => {
                setStoreId(e.target.value);
                localStorage.setItem(KEY_STORE, e.target.value);
              }}
              className="rounded-lg border border-white/15 bg-zinc-800 px-2 py-1 text-sm"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : (
            store && <span className="text-zinc-400">· {store.name}</span>
          )}
        </div>
        {device ? (
          info && <span className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-zinc-900">{DEVICE_STATION_LABEL[info.station]}<span className="ml-2 rounded-full bg-zinc-900 px-1.5 text-xs text-white">{counts[view]}</span></span>
        ) : (
        <nav className="flex flex-wrap gap-1.5" aria-label="Tela">
          {(['all', ...STATIONS] as View[]).map((v) => (
            <button
              key={v}
              onClick={() => chooseView(v)}
              aria-pressed={view === v}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ${view === v ? 'bg-white text-zinc-900' : 'bg-white/10 text-zinc-300 hover:bg-white/15'}`}
            >
              {v === 'all' ? 'Tudo' : STATION_LABEL[v]}
              <span className={`ml-2 rounded-full px-1.5 text-xs ${view === v ? 'bg-zinc-900 text-white' : 'bg-white/15'}`}>{counts[v]}</span>
            </button>
          ))}
        </nav>
        )}
        <div className="ml-auto flex items-center gap-2">
          <span className="tabular-nums text-xl font-semibold">{new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
          {canManage && (
            <Link href="/painel/telas" className="rounded-lg bg-white/10 px-3 py-1 text-sm font-medium hover:bg-white/15" title="Conectar TVs e tablets">
              📺 Telas
            </Link>
          )}
          <button onClick={() => setSettings((s) => !s)} className="rounded-lg px-2 py-1 text-zinc-400 hover:bg-white/10 hover:text-white" aria-label="Ajustes do monitor" title="Ajustes">
            ⚙
          </button>
          <button
            onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}
            className="rounded-lg px-2 py-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            aria-label="Tela cheia"
            title="Tela cheia"
          >
            ⛶
          </button>
        </div>
        {settings && (
          <div className="flex w-full flex-wrap items-center gap-4 rounded-xl bg-white/5 p-3 text-sm">
            <span className="text-zinc-400">Cor do tempo de preparo:</span>
            <label className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-full bg-amber-500" /> amarelo depois de
              <input
                type="number"
                min={1}
                max={120}
                value={times.warn}
                onChange={(e) => setTimes((t) => ({ ...t, warn: Number(e.target.value) || 1 }))}
                className="w-16 rounded-lg bg-zinc-800 px-2 py-1"
              />
              min
            </label>
            <label className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-full bg-red-600" /> vermelho depois de
              <input
                type="number"
                min={2}
                max={240}
                value={times.late}
                onChange={(e) => setTimes((t) => ({ ...t, late: Number(e.target.value) || 2 }))}
                className="w-16 rounded-lg bg-zinc-800 px-2 py-1"
              />
              min
            </label>
            <button
              onClick={() => {
                const t = times.late > times.warn ? times : { warn: times.warn, late: times.warn + 1 };
                setTimes(t);
                localStorage.setItem(KEY_TIMES, JSON.stringify(t));
                setSettings(false);
              }}
              className="rounded-lg bg-white px-3 py-1 font-medium text-zinc-900"
            >
              Salvar
            </button>
            <span className="text-zinc-500">A tela escolhida e estes tempos ficam guardados neste aparelho.</span>
          </div>
        )}
      </header>

      {error && <p className="m-4 rounded-lg bg-red-600/20 px-4 py-2 text-red-200">{error}</p>}

      {/* fila */}
      <main className="flex-1 p-4">
        {loaded && !queue.length ? (
          <div className="mt-24 text-center text-zinc-500">
            <p className="text-3xl font-semibold">Nenhum pedido na fila</p>
            <p className="mt-2">
              Os pedidos aparecem aqui quando entram em <strong>Fazendo</strong>
              {view !== 'all' ? ` e têm itens de ${STATION_LABEL[view]}` : ''}.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] items-start gap-4">
            {queue.map((o) => {
              const items = itemsFor(o, view);
              const others = view === 'all' ? [] : STATIONS.filter((s) => s !== view && itemsFor(o, s).length);
              const parts = view === 'all' ? STATIONS.filter((s) => itemsFor(o, s).length) : [];
              return (
                <article key={o.id} className="overflow-hidden rounded-2xl bg-zinc-800 shadow-lg ring-1 ring-white/10">
                  <div className={`${color(o)} flex items-center gap-3 px-4 py-2.5 text-white`}>
                    <span className="text-3xl font-black">#{o.number}</span>
                    <span className="flex-1 leading-tight">
                      <span className="block text-base font-bold">{typeLabel(o)}</span>
                      <span className="block text-xs opacity-90">
                        {CHANNEL[o.channel]?.label ?? o.channel}
                        {o.externalDisplayId ? ` ${o.externalDisplayId}` : ''}
                      </span>
                    </span>
                    <span className="tabular-nums text-2xl font-bold">{elapsed(now - since(o))}</span>
                  </div>
                  <div className="px-4 pt-2 text-sm text-zinc-400">
                    {o.hasAdded && <span className="mr-2 rounded bg-amber-400 px-1.5 py-0.5 font-semibold text-amber-950">Itens somados</span>}
                    {o.customerName}
                    {o.waiterName ? ` · garçom ${o.waiterName}` : ''}
                    {o.scheduledFor && (
                      <span className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-200">
                        Agendado {new Date(o.scheduledFor).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>
                  <ul className="divide-y divide-white/5 px-2 py-1">
                    {items.map((i) => {
                      const off = checked.has(i.id);
                      return (
                        <li key={i.id}>
                          <button
                            onClick={() =>
                              setChecked((c) => {
                                const n = new Set(c);
                                if (off) n.delete(i.id);
                                else n.add(i.id);
                                return n;
                              })
                            }
                            className={`w-full rounded-lg px-2 py-2 text-left hover:bg-white/5 ${off ? 'opacity-40' : ''}`}
                          >
                            <span className={`flex gap-2 text-lg font-semibold ${off ? 'line-through' : ''}`}>
                              <span className="text-amber-300">{qtyLabel(i.quantity, i.soldByWeight)}</span>
                              <span className="flex-1">{i.name}</span>
                              {view === 'all' && parts.length > 1 && <span className="self-center rounded bg-white/10 px-1.5 text-xs font-medium text-zinc-300">{STATION_LABEL[i.station]}</span>}
                            </span>
                            {(i.options ?? []).map((x, k) => (
                              <span key={k} className="block pl-7 text-sm text-zinc-300">
                                • {x.quantity > 1 ? `${x.quantity}x ` : ''}
                                {x.name} <span className="text-zinc-500">({x.groupName})</span>
                              </span>
                            ))}
                            {i.notes && <span className="mt-1 block rounded-md bg-amber-400/15 px-2 py-1 text-sm font-medium text-amber-200">⚠ {i.notes}</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {o.notes && <p className="mx-4 mb-2 rounded-md bg-amber-400/15 px-2 py-1 text-sm text-amber-200">Obs. do pedido: {o.notes}</p>}
                  {(others.length > 0 || (view === 'all' && parts.length > 1)) && (
                    <p className="px-4 pb-1 text-xs text-zinc-500">
                      {view === 'all'
                        ? parts.map((s) => `${STATION_LABEL[s]} ${o.kitchenDone?.[s] ? '✓' : '…'}`).join(' · ')
                        : `Também tem: ${others.map((s) => `${STATION_LABEL[s]}${o.kitchenDone?.[s] ? ' ✓' : ''}`).join(', ')}`}
                    </p>
                  )}
                  <div className="p-3">
                    <button
                      onClick={() => mark(o, true)}
                      disabled={busy === o.id}
                      className="w-full rounded-xl bg-emerald-500 py-3 text-lg font-bold text-emerald-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {busy === o.id ? 'Salvando…' : 'Pronto ✓'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* prontos há pouco: desfazer um toque errado */}
      {recent.length > 0 && (
        <footer className="sticky bottom-0 flex items-center gap-2 overflow-x-auto border-t border-white/10 bg-zinc-900 px-4 py-2 text-sm">
          <span className="shrink-0 text-zinc-500">Prontos:</span>
          {recent.map((o) => (
            <button
              key={o.id}
              onClick={() => confirm(`Voltar o pedido #${o.number} para a fila?`) && mark(o, false)}
              className="shrink-0 rounded-full bg-white/10 px-3 py-1 hover:bg-white/20"
              title="Voltar para a fila"
            >
              #{o.number} <span className="text-zinc-400">↺</span>
            </button>
          ))}
        </footer>
      )}

      {undo && (
        <div className="fixed bottom-16 left-1/2 z-30 flex -translate-x-1/2 items-center gap-4 rounded-xl bg-white px-5 py-3 text-zinc-900 shadow-2xl">
          <span>
            Pedido <strong>#{undo.number}</strong> pronto
          </span>
          <button
            onClick={() => {
              const o = orders.find((x) => x.id === undo.id);
              if (o) mark(o, false);
            }}
            className="font-semibold text-brand"
          >
            Desfazer
          </button>
        </div>
      )}
    </div>
  );
}

/** quando esta tela marcou pronto (para ordenar a lista de prontos) */
function doneAt(o: KitchenOrder, view: View) {
  if (view === 'all') return o.kitchenReadyAt;
  return o.kitchenDone?.[view] ?? null;
}
