'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DispatchModal, type DispatchMode } from '@/components/deliveries/dispatch-modal';
import { Bell, BellOff } from '@/components/icons';
import { Alert, Modal } from '@/components/ui';
import { Columns3, Printer, Search, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useCan } from '@/lib/permissions';
import {
  ALLOWED,
  COLUMNS,
  NEXT,
  STATUS_LABEL,
  SOUND_KEY,
  matchesSearch,
  needsPayment,
  setBoardStore,
  subscribeOrders,
  type BoardOrder,
  type OrderStatus,
} from '@/lib/orders';
import { playOrderSound, playStoreSound, setWaitingOrders, storeSound, unlockSound } from '@/lib/order-sound';
import { OrderCard } from './order-card';
import { ReceivePaymentModal } from './receive-payment';
import { KeepScreenOnButton } from './keep-screen-on';
import { OrderDetailModal, printOrderAuto } from './order-detail';

/** Som ligado é o padrão; só fica desligado se o usuário desligar ("0"). */

const ALL_STATUSES = COLUMNS.map((c) => c.status);
/** cor do total de cada status agrupado acima do quadro */
const STATUS_TONE: Record<OrderStatus, string> = {
  placed: 'bg-brand text-brand-contrast',
  preparing: 'bg-amber-100 text-amber-900',
  dispatch: 'bg-sky-100 text-sky-900',
  completed: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-red-100 text-red-700',
};
const columnsKey = (storeId: string) => `dwl.quadro.colunas.${storeId}`;
/** impressão automática neste aparelho: guarda desde quando está ligada (só imprime o que entrar em preparo depois) */
const autoPrintKey = (storeId: string) => `dwl.quadro.imprimir.${storeId}`;
/** pedidos já impressos automaticamente neste aparelho (não repete ao recarregar) */
const printedKey = (storeId: string) => `dwl.quadro.impressos.${storeId}`;

function readPrinted(storeId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(printedKey(storeId)) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
/** Colunas salvas neste aparelho (padrão: todas). */
function readColumns(storeId: string): OrderStatus[] {
  try {
    const v = JSON.parse(localStorage.getItem(columnsKey(storeId)) ?? 'null');
    const list = Array.isArray(v) ? ALL_STATUSES.filter((s) => v.includes(s)) : [];
    return list.length ? list : ALL_STATUSES;
  } catch {
    return ALL_STATUSES;
  }
}

export function OrderBoard({ storeId, storeName }: { storeId: string; storeName: string }) {
  // cozinha: só vê os pedidos e imprime (sem mover, editar ou cancelar)
  const readOnly = !useCan()('orders.manage');
  const [orders, setOrders] = useState<BoardOrder[] | null>(null);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<{ id: string; cancel?: boolean } | null>(null);
  const [dispatching, setDispatching] = useState<{ order: BoardOrder; mode: DispatchMode } | null>(null);
  /** concluir pedido ainda a receber: pede a forma de pagamento antes */
  const [receiving, setReceiving] = useState<BoardOrder | null>(null);
  const [dragOver, setDragOver] = useState<OrderStatus | null>(null);
  const [dragFrom, setDragFrom] = useState<OrderStatus | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [soundReady, setSoundReady] = useState(false);
  const [mobileColumn, setMobileColumn] = useState<OrderStatus>('placed');
  const [toast, setToast] = useState('');
  /** colunas que aparecem no quadro (o resto fica agrupado acima, com o total) */
  const [visible, setVisible] = useState<OrderStatus[]>(ALL_STATUSES);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [hiddenOpen, setHiddenOpen] = useState<OrderStatus | null>(null);
  /** busca: cliente, endereço, plataforma, pagamento, mesa/comanda, número… */
  const [query, setQuery] = useState('');
  const dragging = useRef<BoardOrder | null>(null);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soundOnRef = useRef(true);

  const load = useCallback(
    () =>
      api<BoardOrder[]>(`/stores/${storeId}/orders/board`)
        .then((list) => {
          setOrders(list);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [storeId],
  );

  // carga inicial + relógio dos cards (minutos desde o pedido)
  useEffect(() => {
    load();
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [load]);

  // som: ligado por padrão. Tenta liberar já; se o navegador bloquear,
  // libera no primeiro toque/clique/tecla em qualquer lugar da tela.
  useEffect(() => {
    const on = localStorage.getItem(SOUND_KEY) !== '0';
    soundOnRef.current = on;
    let cancelled = false;
    const tryUnlock = () =>
      unlockSound().then((ok) => {
        if (cancelled) return;
        setSoundReady(ok);
        if (ok) remove();
      });
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    const remove = () => events.forEach((ev) => window.removeEventListener(ev, tryUnlock));
    queueMicrotask(() => {
      if (cancelled) return;
      setSoundOn(on);
      tryUnlock();
    });
    events.forEach((ev) => window.addEventListener(ev, tryUnlock));
    return () => {
      cancelled = true;
      remove();
    };
  }, []);

  // colunas escolhidas neste aparelho para esta loja
  useEffect(() => {
    const saved = readColumns(storeId);
    queueMicrotask(() => {
      setVisible(saved);
      setMobileColumn((c) => (saved.includes(c) ? c : saved[0]));
    });
  }, [storeId]);

  // impressão automática: ligada neste aparelho, imprime cada pedido que entra em preparo
  const [autoPrintSince, setAutoPrintSince] = useState<string | null>(null);
  useEffect(() => {
    const saved = localStorage.getItem(autoPrintKey(storeId));
    queueMicrotask(() => setAutoPrintSince(saved));
  }, [storeId]);

  function toggleAutoPrint() {
    if (autoPrintSince) {
      localStorage.removeItem(autoPrintKey(storeId));
      setAutoPrintSince(null);
      return;
    }
    const since = new Date().toISOString();
    localStorage.setItem(autoPrintKey(storeId), since);
    setAutoPrintSince(since);
  }

  useEffect(() => {
    if (!autoPrintSince || !orders) return;
    const since = new Date(autoPrintSince).getTime();
    const printed = readPrinted(storeId);
    const due = orders.filter(
      (o) => o.status === 'preparing' && new Date(o.preparingAt ?? o.placedAt).getTime() >= since && !printed.includes(o.id),
    );
    if (!due.length) return;
    // marca antes de imprimir: outra aba ou um recarregamento não imprime de novo
    localStorage.setItem(printedKey(storeId), JSON.stringify([...printed, ...due.map((o) => o.id)].slice(-300)));
    due.sort((a, b) => a.number - b.number).forEach((o) => printOrderAuto(o, storeName));
  }, [orders, autoPrintSince, storeId, storeName]);

  function toggleColumn(s: OrderStatus) {
    const next = visible.includes(s) ? visible.filter((x) => x !== s) : ALL_STATUSES.filter((x) => x === s || visible.includes(x));
    if (!next.length) return; // pelo menos uma coluna
    setVisible(next);
    if (!next.includes(mobileColumn)) setMobileColumn(next[0]);
    localStorage.setItem(columnsKey(storeId), JSON.stringify(next));
  }

  // o aviso global do painel não repete o som/aviso desta loja
  useEffect(() => {
    setBoardStore(storeId);
    return () => setBoardStore(null);
  }, [storeId]);

  // tempo real: a cada aviso recarrega o quadro (agrupando avisos próximos)
  useEffect(() => {
    return subscribeOrders(storeId, {
      onStatus: (ok) => {
        setConnected(ok);
        if (ok) load(); // ao reconectar, sincroniza o que pode ter perdido
      },
      onEvent: (e) => {
        if (reloadTimer.current) clearTimeout(reloadTimer.current);
        reloadTimer.current = setTimeout(load, 250);
        if (e.op === 'INSERT') {
          if (soundOnRef.current) playStoreSound(storeId);
          setNewIds((s) => new Set(s).add(e.orderId));
          setToast(`Novo pedido #${e.number}`);
          setTimeout(() => setToast(''), 5000);
        }
      },
    });
  }, [storeId, load]);

  // título da aba avisa quantos pedidos novos aguardam aceite
  const waiting = orders?.filter((o) => o.status === 'placed').length ?? 0;
  // alarme: com "repetir até aceitar", o som repete enquanto houver pedido em Novos
  const waitingIds = orders?.filter((o) => o.status === 'placed').map((o) => o.id).join(',') ?? '';
  useEffect(() => {
    if (orders) setWaitingOrders(storeId, waitingIds ? waitingIds.split(',') : []);
  }, [storeId, waitingIds, orders]);
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = waiting ? `(${waiting}) ${base}` : base;
  }, [waiting]);

  function toggleSound() {
    const on = !soundOn;
    setSoundOn(on);
    soundOnRef.current = on;
    localStorage.setItem(SOUND_KEY, on ? '1' : '0');
    if (on) unlockSound().then((ok) => (setSoundReady(ok), ok && playOrderSound(storeSound(storeId).sound)));
  }

  async function move(order: BoardOrder, to: OrderStatus) {
    if (readOnly || to === order.status) return;
    if (!ALLOWED[order.status].includes(to)) {
      setError(`Não é possível mover de ${STATUS_LABEL[order.status]} para ${STATUS_LABEL[to]}`);
      return;
    }
    if (to === 'cancelled') {
      setDetail({ id: order.id, cancel: true });
      return;
    }
    // pedido de entrega saindo da cozinha: pergunta quem vai levar
    if (to === 'dispatch' && order.type === 'delivery' && (order.status === 'placed' || order.status === 'preparing')) {
      setDispatching({ order, mode: 'dispatch' });
      return;
    }
    // só conclui pedido pago (e com a forma definida)
    if (to === 'completed' && needsPayment(order)) {
      setReceiving(order);
      return;
    }
    // pedido de entrega concluído sem ter sido despachado: pergunta quem entregou
    if (to === 'completed' && order.type === 'delivery' && !order.courierName) {
      setDispatching({ order, mode: 'complete' });
      return;
    }
    setError('');
    setNewIds((s) => {
      const n = new Set(s);
      n.delete(order.id);
      return n;
    });
    // otimista: move na hora e desfaz se a API recusar
    setOrders((list) => list?.map((o) => (o.id === order.id ? { ...o, status: to } : o)) ?? null);
    setBusyIds((s) => new Set(s).add(order.id));
    try {
      await api(`/orders/${order.id}/status`, { method: 'PUT', json: { status: to } });
    } catch (e) {
      setError((e as Error).message);
      load();
    } finally {
      setBusyIds((s) => {
        const n = new Set(s);
        n.delete(order.id);
        return n;
      });
    }
  }

  if (!orders) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando pedidos…</p>;

  const found = query.trim() ? orders.filter((o) => matchesSearch(o, query)) : orders;
  const count = (s: OrderStatus) => found.filter((o) => o.status === s).length;
  const shownColumns = COLUMNS.filter((c) => visible.includes(c.status));
  const hiddenColumns = COLUMNS.filter((c) => !visible.includes(c.status));
  const isFinished = (s: OrderStatus) => s === 'completed' || s === 'cancelled';
  const ordersIn = (s: OrderStatus) => {
    const list = found.filter((o) => o.status === s);
    // finalizados: o que acabou de ser concluído/cancelado aparece primeiro
    if (isFinished(s)) list.sort((a, b) => (b.completedAt ?? b.cancelledAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.cancelledAt ?? a.updatedAt));
    return list;
  };

  function drop(e: React.DragEvent, to: OrderStatus) {
    e.preventDefault();
    setDragOver(null);
    const o = dragging.current;
    dragging.current = null;
    setDragFrom(null);
    if (o) move(o, to);
  }

  const card = (o: BoardOrder, finished: boolean) => (
    <OrderCard
      key={o.id}
      order={o}
      now={now}
      compact={finished}
      isNew={newIds.has(o.id) && o.status === 'placed'}
      busy={busyIds.has(o.id)}
      readOnly={readOnly}
      onOpen={() => {
        setHiddenOpen(null);
        setDetail({ id: o.id });
      }}
      onAdvance={() => {
        const next = NEXT[o.status];
        if (next) move(o, next.to);
      }}
      onDragEnd={() => {
        setDragFrom(null);
        setDragOver(null);
      }}
      onDragStart={(e) => {
        dragging.current = o;
        setDragFrom(o.status);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', o.id);
      }}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={`flex items-center gap-1.5 ${connected ? 'text-emerald-700' : 'text-amber-700'}`}>
          <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-500' : 'animate-pulse bg-amber-500'}`} />
          {connected ? 'Ao vivo' : 'Reconectando…'}
        </span>
        <button
          onClick={toggleSound}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1 ${
            !soundOn ? 'bg-zinc-100 text-zinc-500' : soundReady ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-100 text-amber-900'
          }`}
          title={soundOn ? 'Clique para desligar o som' : 'Clique para ligar o som'}
        >
          {soundOn ? <Bell aria-hidden strokeWidth={1.75} className="h-4 w-4" /> : <BellOff aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
          {!soundOn ? 'Som desligado' : soundReady ? 'Som ligado' : 'Toque na tela para liberar o som'}
        </button>
        <KeepScreenOnButton />
        <button
          onClick={toggleAutoPrint}
          aria-pressed={!!autoPrintSince}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1 ${
            autoPrintSince ? 'bg-emerald-50 text-emerald-800' : 'bg-white text-zinc-700 ring-1 ring-zinc-200 hover:ring-zinc-400'
          }`}
          title={
            autoPrintSince
              ? 'Este aparelho imprime sozinho cada pedido que entra em preparo. Clique para desligar.'
              : 'Imprimir sozinho, neste aparelho, cada pedido que entrar em preparo'
          }
        >
          <Printer aria-hidden strokeWidth={1.75} className="h-4 w-4" />
          {autoPrintSince ? 'Impressão automática ligada' : 'Impressão automática'}
        </button>
        <div className="relative">
          <button
            onClick={() => setColumnsOpen((v) => !v)}
            aria-expanded={columnsOpen}
            className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-zinc-700 ring-1 ring-zinc-200 hover:ring-zinc-400"
          >
            <Columns3 aria-hidden strokeWidth={1.75} className="h-4 w-4" />
            Colunas
          </button>
          {columnsOpen && (
            <>
              <button aria-label="Fechar" className="fixed inset-0 z-30 cursor-default" onClick={() => setColumnsOpen(false)} />
              <div className="absolute left-0 top-full z-40 mt-2 w-64 rounded-xl bg-white p-3 shadow-xl ring-1 ring-zinc-200">
                <p className="mb-2 text-xs text-zinc-500">Colunas do quadro neste aparelho. As outras ficam agrupadas acima, com o total.</p>
                <ul className="flex flex-col gap-1">
                  {COLUMNS.map((c) => (
                    <li key={c.status}>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-zinc-50">
                        <input
                          type="checkbox"
                          checked={visible.includes(c.status)}
                          disabled={visible.length === 1 && visible.includes(c.status)}
                          onChange={() => toggleColumn(c.status)}
                          className="h-4 w-4 accent-[var(--brand-primary)]"
                        />
                        <span className="flex-1">{c.title}</span>
                        <span className="text-xs text-zinc-400">{count(c.status)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
        <span className="hidden text-zinc-400 lg:inline">
          {readOnly ? 'Toque no pedido para ver os itens e imprimir.' : 'Arraste os cards entre as colunas ou use o botão de cada pedido.'}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
            placeholder="Buscar: cliente, endereço, iFood, Pix, mesa 12, #123…"
            aria-label="Buscar pedidos"
            className="h-10 w-full rounded-xl bg-white pl-9 pr-9 text-sm shadow-sm ring-1 ring-zinc-200 outline-none focus:ring-2 focus:ring-brand [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          )}
        </div>
        {query.trim() && (
          <span className="text-sm text-zinc-600">
            {found.length === 0 ? 'Nenhum pedido encontrado' : `${found.length} ${found.length === 1 ? 'pedido encontrado' : 'pedidos encontrados'}`}
          </span>
        )}
      </div>

      {error && <Alert>{error}</Alert>}

      {/* status escondidos do quadro: agrupados aqui, com o total; tocar abre a lista, e dá para soltar um card em cima */}
      {hiddenColumns.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {hiddenColumns.map((c) => {
            const n = count(c.status);
            const canDrop = dragFrom ? ALLOWED[dragFrom].includes(c.status) : false;
            return (
              <button
                key={c.status}
                onClick={() => setHiddenOpen(c.status)}
                onDragOver={(e) => {
                  if (!canDrop) return;
                  e.preventDefault();
                  setDragOver(c.status);
                }}
                onDragLeave={() => setDragOver((s) => (s === c.status ? null : s))}
                onDrop={(e) => drop(e, c.status)}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm shadow-sm ring-1 transition ${
                  dragOver === c.status ? 'bg-brand/15 ring-2 ring-brand' : canDrop ? 'bg-white ring-brand/50' : 'bg-white ring-zinc-200 hover:ring-zinc-400'
                }`}
              >
                <span className="font-medium">{c.title}</span>
                <span className={`min-w-6 rounded-full px-1.5 text-center text-xs font-semibold ${n ? STATUS_TONE[c.status] : 'bg-zinc-100 text-zinc-400'}`}>{n}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* celular: uma coluna por vez */}
      <div className="-mx-4 flex gap-1 overflow-x-auto px-4 md:hidden">
        {shownColumns.map((c) => (
          <button
            key={c.status}
            onClick={() => setMobileColumn(c.status)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm ${
              mobileColumn === c.status ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-600 ring-1 ring-zinc-200'
            }`}
          >
            {c.title}
            <span className={`rounded-full px-1.5 text-xs ${mobileColumn === c.status ? 'bg-white/20' : 'bg-zinc-100'}`}>{count(c.status)}</span>
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col md:grid md:auto-cols-[minmax(250px,1fr)] md:grid-flow-col md:gap-3 md:overflow-x-auto md:pb-2">
        {shownColumns.map((col) => {
          const finished = isFinished(col.status);
          const list = ordersIn(col.status);
          const canDrop = dragFrom ? ALLOWED[dragFrom].includes(col.status) : false;
          // com poucas colunas, os finalizados não ficam espremidos
          const narrow = finished && shownColumns.length > 2;
          return (
            <section
              key={col.status}
              onDragOver={(e) => {
                if (!canDrop) return;
                e.preventDefault();
                setDragOver(col.status);
              }}
              onDragLeave={() => setDragOver((s) => (s === col.status ? null : s))}
              onDrop={(e) => drop(e, col.status)}
              className={`min-h-0 flex-col rounded-2xl p-2 transition md:flex ${mobileColumn === col.status ? 'flex flex-1' : 'hidden'} ${
                dragOver === col.status ? 'bg-brand/15 ring-2 ring-brand' : finished ? 'bg-zinc-100/60' : 'bg-zinc-200/60'
              } ${narrow ? 'md:max-w-72' : ''}`}
            >
              <header className="hidden items-baseline gap-2 px-1 pb-2 pt-1 md:flex">
                <h2 className="font-semibold">{col.title}</h2>
                <span className="rounded-full bg-white px-2 text-xs font-medium text-zinc-600">{list.length}</span>
                {col.hint && <span className="truncate text-[11px] text-zinc-500">{col.hint}</span>}
              </header>
              <div className="flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto">
                {list.map((o) => card(o, finished))}
                {list.length === 0 && <p className="px-2 py-6 text-center text-xs text-zinc-400">Nenhum pedido</p>}
              </div>
            </section>
          );
        })}
      </div>

      {hiddenOpen && (
        <Modal title={`${STATUS_LABEL[hiddenOpen]} · ${count(hiddenOpen)}`} onClose={() => setHiddenOpen(null)} wide>
          <div className="grid gap-2 sm:grid-cols-2">
            {ordersIn(hiddenOpen).map((o) => card(o, isFinished(hiddenOpen)))}
          </div>
          {count(hiddenOpen) === 0 && <p className="py-6 text-center text-sm text-zinc-400">Nenhum pedido</p>}
        </Modal>
      )}

      {toast && (
        <div role="status" className="fixed inset-x-4 top-16 z-40 rounded-xl bg-zinc-900 px-4 py-3 text-center text-sm font-medium text-white shadow-xl md:inset-x-auto md:right-6 md:top-6">
          <Bell aria-hidden strokeWidth={1.75} className="mr-1.5 inline h-4 w-4 align-[-3px]" />
          {toast}
        </div>
      )}

      {receiving && (
        <ReceivePaymentModal
          order={receiving}
          onClose={() => setReceiving(null)}
          onPaid={(o) => {
            const paid = { ...receiving, ...o };
            setReceiving(null);
            setOrders((list) => list?.map((x) => (x.id === o.id ? { ...x, ...o } : x)) ?? null);
            move(paid, 'completed');
          }}
        />
      )}

      {dispatching && (
        <DispatchModal
          storeId={storeId}
          order={dispatching.order}
          mode={dispatching.mode}
          candidates={orders.filter(
            (o) =>
              o.id !== dispatching.order.id &&
              o.type === 'delivery' &&
              (o.status === 'preparing' || (o.status === 'dispatch' && !o.courierName)),
          )}
          onClose={() => setDispatching(null)}
          onDone={() => {
            setDispatching(null);
            setDetail(null);
            load();
          }}
        />
      )}

      {detail && (
        <OrderDetailModal
          orderId={detail.id}
          storeName={storeName}
          startWithCancel={detail.cancel}
          readOnly={readOnly}
          onClose={() => setDetail(null)}
          onDispatch={(o, mode) => {
            // fecha o detalhe para a escolha do entregador ficar na frente
            setDetail(null);
            setDispatching({ order: o, mode: mode ?? (o.status === 'completed' ? 'assign' : 'dispatch') });
          }}
          onChanged={(o) => setOrders((list) => list?.map((x) => (x.id === o.id ? { ...x, ...o } : x)) ?? null)}
        />
      )}
    </div>
  );
}
