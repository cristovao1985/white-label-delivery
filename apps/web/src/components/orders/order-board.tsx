'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DispatchModal, type DispatchMode } from '@/components/deliveries/dispatch-modal';
import { Bell, BellOff } from '@/components/icons';
import { Alert } from '@/components/ui';
import { api } from '@/lib/api';
import { useCan } from '@/lib/permissions';
import {
  ALLOWED,
  COLUMNS,
  NEXT,
  STATUS_LABEL,
  playNewOrderSound,
  SOUND_KEY,
  setBoardStore,
  subscribeOrders,
  unlockSound,
  type BoardOrder,
  type OrderStatus,
} from '@/lib/orders';
import { OrderCard } from './order-card';
import { KeepScreenOnButton } from './keep-screen-on';
import { OrderDetailModal } from './order-detail';

/** Som ligado é o padrão; só fica desligado se o usuário desligar ("0"). */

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
  const [dragOver, setDragOver] = useState<OrderStatus | null>(null);
  const [dragFrom, setDragFrom] = useState<OrderStatus | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [soundReady, setSoundReady] = useState(false);
  const [mobileColumn, setMobileColumn] = useState<OrderStatus>('placed');
  const [toast, setToast] = useState('');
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
          if (soundOnRef.current) playNewOrderSound();
          setNewIds((s) => new Set(s).add(e.orderId));
          setToast(`Novo pedido #${e.number}`);
          setTimeout(() => setToast(''), 5000);
        }
      },
    });
  }, [storeId, load]);

  // título da aba avisa quantos pedidos novos aguardam aceite
  const waiting = orders?.filter((o) => o.status === 'placed').length ?? 0;
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = waiting ? `(${waiting}) ${base}` : base;
  }, [waiting]);

  function toggleSound() {
    const on = !soundOn;
    setSoundOn(on);
    soundOnRef.current = on;
    localStorage.setItem(SOUND_KEY, on ? '1' : '0');
    if (on) unlockSound().then((ok) => (setSoundReady(ok), ok && playNewOrderSound()));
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

  const count = (s: OrderStatus) => orders.filter((o) => o.status === s).length;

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
        <span className="hidden text-zinc-400 lg:inline">
          {readOnly ? 'Toque no pedido para ver os itens e imprimir.' : 'Arraste os cards entre as colunas ou use o botão de cada pedido.'}
        </span>
      </div>

      {error && <Alert>{error}</Alert>}

      {/* celular: uma coluna por vez */}
      <div className="-mx-4 flex gap-1 overflow-x-auto px-4 md:hidden">
        {COLUMNS.map((c) => (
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
        {COLUMNS.map((col) => {
          const finished = col.status === 'completed' || col.status === 'cancelled';
          const list = orders.filter((o) => o.status === col.status);
          // finalizados: o que acabou de ser concluído/cancelado aparece primeiro
          if (finished) list.sort((a, b) => (b.completedAt ?? b.cancelledAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.cancelledAt ?? a.updatedAt));
          const canDrop = dragFrom ? ALLOWED[dragFrom].includes(col.status) : false;
          return (
            <section
              key={col.status}
              onDragOver={(e) => {
                if (!canDrop) return;
                e.preventDefault();
                setDragOver(col.status);
              }}
              onDragLeave={() => setDragOver((s) => (s === col.status ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                const o = dragging.current;
                dragging.current = null;
                setDragFrom(null);
                if (o) move(o, col.status);
              }}
              className={`min-h-0 flex-col rounded-2xl p-2 transition md:flex ${mobileColumn === col.status ? 'flex flex-1' : 'hidden'} ${
                dragOver === col.status ? 'bg-brand/15 ring-2 ring-brand' : finished ? 'bg-zinc-100/60' : 'bg-zinc-200/60'
              } ${finished ? 'md:max-w-72' : ''}`}
            >
              <header className="hidden items-baseline gap-2 px-1 pb-2 pt-1 md:flex">
                <h2 className="font-semibold">{col.title}</h2>
                <span className="rounded-full bg-white px-2 text-xs font-medium text-zinc-600">{list.length}</span>
                {col.hint && <span className="truncate text-[11px] text-zinc-500">{col.hint}</span>}
              </header>
              <div className="flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto">
                {list.map((o) => (
                  <OrderCard
                    key={o.id}
                    order={o}
                    now={now}
                    compact={finished}
                    isNew={newIds.has(o.id) && o.status === 'placed'}
                    busy={busyIds.has(o.id)}
                    readOnly={readOnly}
                    onOpen={() => setDetail({ id: o.id })}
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
                ))}
                {list.length === 0 && <p className="px-2 py-6 text-center text-xs text-zinc-400">Nenhum pedido</p>}
              </div>
            </section>
          );
        })}
      </div>

      {toast && (
        <div role="status" className="fixed inset-x-4 top-16 z-40 rounded-xl bg-zinc-900 px-4 py-3 text-center text-sm font-medium text-white shadow-xl md:inset-x-auto md:right-6 md:top-6">
          <Bell aria-hidden strokeWidth={1.75} className="mr-1.5 inline h-4 w-4 align-[-3px]" />
          {toast}
        </div>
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
          onDispatch={(o) => {
            // fecha o detalhe para a escolha do entregador ficar na frente
            setDetail(null);
            setDispatching({ order: o, mode: o.status === 'completed' ? 'assign' : 'dispatch' });
          }}
          onChanged={(o) => setOrders((list) => list?.map((x) => (x.id === o.id ? { ...x, ...o } : x)) ?? null)}
        />
      )}
    </div>
  );
}
