'use client';

import Link from 'next/link';
import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { DispatchModal, type DispatchMode } from '@/components/deliveries/dispatch-modal';
import { Bell, BellOff } from '@/components/icons';
import { Alert, Modal } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { ChevronsLeftRight, ChevronsRightLeft, Columns3, Printer, Search, SlidersHorizontal, X } from 'lucide-react';
import { api } from '@/lib/api';
import { notify } from '@/lib/notify';
import { useCan, useMayMove } from '@/lib/permissions';
import {
  ALLOWED,
  COLUMNS,
  stageOf,
  statusOfStage,
  type Stage,
  NEXT,
  STATUS_LABEL,
  SOUND_KEY,
  cleanTab,
  matchesSearch,
  needsPayment,
  openTabs,
  accountNumber,
  isEmptyTable,
  tabName,
  setBoardStore,
  subscribeOrders,
  type BoardOrder,
  type OrderStatus,
} from '@/lib/orders';
import { playOrderSound, playStoreSound, setWaitingOrders, storeSound, unlockSound } from '@/lib/order-sound';
import { OrderCard } from './order-card';
import { KitchenCheckModal, leavesKitchen } from './kitchen-check';
import { OrderList, SwitchRow } from './order-list';
import { ReceivePaymentModal } from './receive-payment';
import { PauseOrders } from './pause-orders';
import { KeepScreenOnRow } from './keep-screen-on';
import { OrderPushRow } from './order-push-row';
import { OrderDetailModal } from './order-detail';
import { useReturnFocus } from '@/lib/use-return-focus';
import { markRead, useScanner } from '@/lib/use-scanner';
import { autoPrintSince as readAutoPrint, onAutoPrintChange, setAutoPrint } from '@/lib/auto-print';

/** Som ligado é o padrão; só fica desligado se o usuário desligar ("0"). */

const ALL_STATUSES = COLUMNS.map((c) => c.status);
/** cor do total de cada status agrupado acima do quadro */
const STATUS_TONE: Record<Stage, string> = {
  consuming: 'bg-orange-100 text-orange-900',
  placed: 'bg-brand text-brand-contrast',
  preparing: 'bg-amber-100 text-amber-900',
  dispatch: 'bg-sky-100 text-sky-900',
  completed: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-red-100 text-red-700',
};
const columnsKey = (storeId: string) => `dwl.quadro.etapas.${storeId}`;
/** escolhas de antes da coluna Consumindo */
const oldColumnsKey = (storeId: string) => `dwl.quadro.colunas.${storeId}`;
/** Padrão do quadro: só o que ainda dá trabalho. As outras ficam acima, com o total. */
const DEFAULT_COLUMNS: Stage[] = ['placed', 'preparing'];
/** Loja que atende mesas também vê quem está consumindo. */
const DINE_IN_COLUMNS: Stage[] = [...DEFAULT_COLUMNS, 'consuming'];
/** Colunas escolhidas neste aparelho (null = ninguém escolheu). */
function readColumns(storeId: string): Stage[] | null {
  try {
    const now = localStorage.getItem(columnsKey(storeId));
    const v = JSON.parse(now ?? localStorage.getItem(oldColumnsKey(storeId)) ?? 'null');
    if (!Array.isArray(v)) return null;
    // quem via Entrega via também as mesas servidas: continuam à vista
    const list = ALL_STATUSES.filter((s) => v.includes(s) || (!now && s === 'consuming' && v.includes('dispatch')));
    return list.length ? list : null;
  } catch {
    return null;
  }
}

const openedKey = (storeId: string) => `dwl.quadro.abertas.${storeId}`;
function readOpened(storeId: string): Stage[] {
  try {
    const v = JSON.parse(localStorage.getItem(openedKey(storeId)) ?? '[]');
    return Array.isArray(v) ? ALL_STATUSES.filter((s) => v.includes(s)) : [];
  } catch {
    return [];
  }
}
/** a partir desta largura cabe o pedido ao lado do quadro */
const WIDE = '(min-width: 1340px)';
const watchWide = (cb: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};

export function OrderBoard({
  storeId,
  storeName,
  dineIn,
  asList,
  hideOrders,
  options,
  action,
}: {
  storeId: string;
  storeName: string;
  /** loja com mesas ou garçons: a coluna Consumindo aparece mesmo sem mesa aberta */
  dineIn?: boolean;
  /** plugin do WhatsApp: pedidos em lista, no lugar das colunas */
  asList?: boolean;
  /** plugin: esconde a busca e a lista; os novos continuam avisados */
  hideOrders?: boolean;
  /** lista: outras chaves no mesmo card do som e da impressão */
  options?: ReactNode;
  /** lista: botão entre o card das chaves e a busca */
  action?: ReactNode;
}) {
  // cozinha: só vê os pedidos e imprime (sem mover, editar ou cancelar)
  const router = useRouter();
  const can = useCan();
  const readOnly = !can('orders.create');
  const mayMove = useMayMove();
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
  /** a cozinha ainda não marcou pronto no monitor: confirma antes de tirar de "Fazendo" */
  const [kitchenCheck, setKitchenCheck] = useState<{ order: BoardOrder; to: OrderStatus } | null>(null);
  const [dragOver, setDragOver] = useState<Stage | null>(null);
  const [dragFrom, setDragFrom] = useState<BoardOrder | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [soundReady, setSoundReady] = useState(false);
  const [mobilePick, setMobileColumn] = useState<Stage>('placed');
  const [toast, setToast] = useState('');
  /** colunas que aparecem no quadro (o resto fica agrupado acima, com o total) */
  const [chosen, setChosen] = useState<Stage[] | null>(null);
  const visible = chosen ?? (dineIn || orders?.some((o) => o.type === 'dine_in' && o.tableLabel) ? DINE_IN_COLUMNS : DEFAULT_COLUMNS);
  const mobileColumn = visible.includes(mobilePick) ? mobilePick : visible[0];
  const [settingsOpen, setSettingsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  /** colunas que ficariam recolhidas e a pessoa abriu (salvas no aparelho) */
  const [opened, setOpened] = useState<Stage[]>([]);
  const boardRef = useRef<HTMLDivElement>(null);
  const wide = useSyncExternalStore(watchWide, () => window.matchMedia(WIDE).matches, () => false);
  /** pedido aberto ao lado do quadro, sem cobrir */
  const docked = wide && !asList && !!detail;
  const closeDetail = useCallback(() => setDetail(null), []);
  const [hiddenOpen, setHiddenOpen] = useState<Stage | null>(null);
  /** lista: só um status (null = todos) */
  const [listFilter, setListFilter] = useState<Stage | null>(null);
  /** busca: cliente, endereço, plataforma, pagamento, mesa/comanda, número… */
  const [query, setQuery] = useState('');
  const dragging = useRef<BoardOrder | null>(null);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soundOnRef = useRef(true);
  /** mesas abertas sem itens: o primeiro item avisa como pedido novo */
  const emptyTables = useRef(new Set<string>());

  const load = useCallback(
    () =>
      api<BoardOrder[]>(`/stores/${storeId}/orders/board`)
        .then((list) => {
          emptyTables.current = new Set(list.filter(isEmptyTable).map((o) => o.id));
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
    queueMicrotask(() => {
      setChosen(readColumns(storeId));
      setOpened(readOpened(storeId));
    });
  }, [storeId]);

  // impressão automática: ligada neste aparelho; quem imprime é o painel todo (lib/auto-print),
  // então continua imprimindo em qualquer tela e com a janela minimizada
  const [autoPrintSince, setAutoPrintSince] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setAutoPrintSince(readAutoPrint(storeId));
    queueMicrotask(sync);
    return onAutoPrintChange(sync);
  }, [storeId]);

  function toggleAutoPrint() {
    setAutoPrintSince(setAutoPrint(storeId, !autoPrintSince));
  }

  function toggleOpened(s: Stage) {
    const next = opened.includes(s) ? opened.filter((x) => x !== s) : [...opened, s];
    setOpened(next);
    localStorage.setItem(openedKey(storeId), JSON.stringify(next));
  }

  // as colunas estreitam ao abrir o painel: o card escolhido continua à vista
  const detailId = detail?.id;
  useEffect(() => {
    if (docked && detailId) boardRef.current?.querySelector('[data-selected]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [docked, detailId]);

  function toggleColumn(s: Stage) {
    const next = visible.includes(s) ? visible.filter((x) => x !== s) : ALL_STATUSES.filter((x) => x === s || visible.includes(x));
    if (!next.length) return; // pelo menos uma coluna
    setChosen(next);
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
        // no plugin, o pedido do WhatsApp que já entrou em preparo foi lançado ali mesmo; o que espera aceite (robô) avisa
        // mesa aberta sem itens não é pedido novo; o primeiro item dela é
        const opened = e.op === 'INSERT' && e.status === 'dispatch';
        const first = e.op === 'UPDATE' && (e.status === 'placed' || e.status === 'preparing') && emptyTables.current.delete(e.orderId);
        if (opened) emptyTables.current.add(e.orderId);
        if ((first || (e.op === 'INSERT' && !opened)) && !(asList && e.channel === 'whatsapp' && e.status !== 'placed')) {
          if (soundOnRef.current) playStoreSound(storeId);
          setNewIds((s) => new Set(s).add(e.orderId));
          setToast(`Novo pedido #${e.number}`);
          setTimeout(() => setToast(''), 5000);
        }
      },
    });
  }, [storeId, load, asList]);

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

  /** aviso do som: desligado, liga; bloqueado pelo navegador, o próprio toque já libera */
  function toggleSoundChip() {
    if (!soundOn) toggleSound();
  }

  /** abre o pedido já nos produtos */
  function addItems(o: BoardOrder) {
    router.push(`/painel/pedidos/${o.id}/editar?produtos=1`);
  }

  async function move(order: BoardOrder, to: OrderStatus, kitchenOk = false) {
    if (readOnly || to === order.status) return;
    if (!ALLOWED[order.status].includes(to)) {
      setError(`Não é possível mover de ${STATUS_LABEL[order.status]} para ${STATUS_LABEL[to]}`);
      return;
    }
    if (!mayMove(order, to)) {
      setError('Receber, despachar, concluir e cancelar é com o caixa.');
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
    if (!kitchenOk && leavesKitchen(order, to)) {
      setKitchenCheck({ order, to });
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
      // o cartão já muda de coluna: sem aviso de sucesso (erro aparece)
      await api(`/orders/${order.id}/status`, { method: 'PUT', json: { status: to }, notify: false });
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

  /** comanda lida (ou digitada + Enter): abre a conta; devolve false se não há conta aberta com esse número */
  function openTab(code: string) {
    const tabs = openTabs(orders ?? [], code);
    if (!tabs.length) return false;
    setHiddenOpen(null);
    if (tabs.length === 1) {
      setQuery('');
      setDetail({ id: tabs[0].id });
    } else {
      setQuery(`comanda ${cleanTab(code)}`);
      notify.warning(`Comanda ${cleanTab(code)} está em ${tabs.length} pedidos`, 'Receba um de cada vez.');
    }
    return true;
  }

  useScanner((code) => {
    if (!openTab(code)) notify.warning(`${tabName(code)} sem conta aberta`, 'Confira o número ou se ela já foi paga.');
  }, !receiving && !dispatching);

  // na janela do WhatsApp não: o cursor é da conversa
  useReturnFocus(searchRef, !asList);

  if (!orders) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando pedidos…</p>;

  const found = query.trim() ? orders.filter((o) => matchesSearch(o, query)) : orders;
  const count = (s: Stage) => found.filter((o) => stageOf(o) === s).length;
  const shownColumns = COLUMNS.filter((c) => visible.includes(c.status));
  const hiddenColumns = COLUMNS.filter((c) => !visible.includes(c.status));
  const isFinished = (s: Stage) => s === 'completed' || s === 'cancelled';
  const ordersIn = (s: Stage) => {
    const list = found.filter((o) => stageOf(o) === s);
    // finalizados: o que acabou de ser concluído/cancelado aparece primeiro
    if (isFinished(s)) list.sort((a, b) => (b.completedAt ?? b.cancelledAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.cancelledAt ?? a.updatedAt));
    return list;
  };

  /** arrastar: a etapa precisa existir para o tipo do pedido (entrega não fica consumindo, mesa não sai para entrega) */
  const mayDrop = (s: Stage) => !!dragFrom && ALLOWED[dragFrom.status].includes(statusOfStage(s)) && stageOf({ status: statusOfStage(s), type: dragFrom.type, tableLabel: dragFrom.tableLabel }) === s;

  function drop(e: React.DragEvent, to: Stage) {
    e.preventDefault();
    setDragOver(null);
    const o = dragging.current;
    dragging.current = null;
    setDragFrom(null);
    if (o) move(o, statusOfStage(to));
  }

  const card = (o: BoardOrder, finished: boolean) => (
    <OrderCard
      key={o.id}
      order={o}
      now={now}
      compact={finished}
      selected={docked && detail?.id === o.id}
      isNew={newIds.has(o.id) && o.status === 'placed'}
      busy={busyIds.has(o.id)}
      readOnly={readOnly}
      onOpen={() => {
        setHiddenOpen(null);
        setDetail({ id: o.id });
      }}
      onAdvance={() => advance(o)}
      onAdd={() => addItems(o)}
      onFinish={() => move(o, 'completed')}
      onDragEnd={() => {
        setDragFrom(null);
        setDragOver(null);
      }}
      onDragStart={(e) => {
        dragging.current = o;
        setDragFrom(o);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', o.id);
      }}
    />
  );

  // coluna vazia vira faixa fina quando há pedidos em outra; Concluído e Cancelado começam recolhidos
  const has = (s: Stage) => orders.some((o) => stageOf(o) === s);
  const working = shownColumns.filter((c) => !isFinished(c.status));
  const canThin = (s: Stage) =>
    isFinished(s) ? working.length > 0 && !(query.trim() && count(s) > 0) : !has(s) && working.some((c) => has(c.status));

  const open = detail && orders.find((o) => o.id === detail.id);
  const detailView = detail && (
    <OrderDetailModal
      // outro pedido começa do zero: nada do anterior fica na tela
      key={`${detail.id}${detail.cancel ? '-cancelar' : ''}`}
      orderId={detail.id}
      version={open ? `${open.status}${open.updatedAt}` : undefined}
      dock={docked}
      storeName={storeName}
      startWithCancel={detail.cancel}
      readOnly={readOnly}
      onClose={closeDetail}
      onDispatch={(o, mode) => {
        // fecha o detalhe para a escolha do entregador ficar na frente
        setDetail(null);
        setDispatching({ order: o, mode: mode ?? (o.status === 'completed' ? 'assign' : 'dispatch') });
      }}
      onChanged={(o) => setOrders((list) => list?.map((x) => (x.id === o.id ? { ...x, ...o } : x)) ?? null)}
    />
  );

  const advance = (o: BoardOrder) => {
    const next = NEXT[o.status];
    if (next) move(o, next.to);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {asList ? (
        <div className="divide-y divide-zinc-100 rounded-2xl bg-white py-1 ring-1 ring-zinc-200">
          {can('orders.manage') && <PauseOrders storeId={storeId} row />}
          {options}
          <SwitchRow
            icon={soundOn ? <Bell aria-hidden strokeWidth={1.75} className="h-4 w-4" /> : <BellOff aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
            label={soundOn ? 'Som ligado' : 'Som desligado'}
            note={soundOn && !soundReady ? 'Toque aqui na coluna para liberar o som.' : undefined}
            checked={soundOn}
            onChange={toggleSound}
          />
          <SwitchRow
            icon={<Printer aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
            label="Impressão automática"
            note={autoPrintSince ? 'Este computador imprime cada pedido que entra em preparo.' : undefined}
            checked={!!autoPrintSince}
            onChange={toggleAutoPrint}
          />
          {!connected && <p className="px-3 py-2 text-xs text-amber-700">Reconectando…</p>}
        </div>
      ) : null}

      {action}

      {hideOrders && count('placed') > 0 && (
        <p role="status" className="rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-900 ring-1 ring-blue-200">
          {count('placed') === 1 ? '1 pedido novo espera' : `${count('placed')} pedidos novos esperam`} o aceite. Ligue “Mostrar os pedidos do dia” para ver.
        </p>
      )}
      <div className={`flex-wrap items-center gap-2 ${hideOrders ? 'hidden' : 'flex'}`}>
        <div className="relative min-w-40 max-w-md flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => {
              const code = e.target.value.trim();
              if (!accountNumber(code)) return setQuery(e.target.value);
              // comanda lida com o cursor na busca: abre sem esperar o Enter
              markRead();
              setQuery('');
              if (!openTab(code)) notify.warning(`${tabName(code)} sem conta aberta`, 'Confira o número ou se ela já foi paga.');
            }}
            onKeyDown={(e) => {
              // o cursor vive aqui: com a busca vazia, Esc fecha o pedido aberto ao lado
              if (e.key === 'Escape') {
                if (!query && docked) setDetail(null);
                setQuery('');
              }
              // número + Enter: comanda digitada ou lida pelo leitor com a busca em foco
              if (e.key === 'Enter' && /^\d+$/.test(query.trim()) && !openTab(query) && !found.length) {
                notify.warning(`${tabName(query)} sem conta aberta`, 'Confira o número ou se ela já foi paga.');
                setQuery('');
              }
            }}
            placeholder="Buscar: cliente, endereço, iFood, Pix, comanda 12, #123…"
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
        {!asList && (
          <>
            {/* só o que precisa de atenção fica à vista; o resto está em Ajustes */}
            <span className={`order-last items-center gap-1.5 text-sm md:order-none md:ml-auto ${connected ? 'hidden text-emerald-700 md:flex' : 'flex text-amber-700'}`}>
              <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-500' : 'animate-pulse bg-amber-500'}`} />
              {connected ? 'Ao vivo' : 'Reconectando…'}
            </span>
            {(!soundOn || !soundReady) && (
              <button
                onClick={toggleSoundChip}
                className={`order-last flex items-center gap-1.5 rounded-full px-3 py-1 text-sm md:order-none ${soundOn ? 'bg-amber-100 text-amber-900' : 'bg-zinc-200 text-zinc-700'}`}
              >
                {soundOn ? <Bell aria-hidden strokeWidth={1.75} className="h-4 w-4" /> : <BellOff aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
                {soundOn ? 'Toque na tela para liberar o som' : 'Som desligado: ligar'}
              </button>
            )}
            <div className="relative">
              <button
                onClick={() => setSettingsOpen((v) => !v)}
                aria-expanded={settingsOpen}
                className="flex h-10 items-center gap-1.5 rounded-xl bg-white px-3 text-sm font-medium text-zinc-700 shadow-sm ring-1 ring-zinc-200 hover:ring-zinc-400"
              >
                <SlidersHorizontal aria-hidden strokeWidth={1.75} className="h-4 w-4" />
                Ajustes
                {autoPrintSince && <Printer aria-label="Impressão automática ligada" strokeWidth={1.75} className="h-4 w-4 text-emerald-700" />}
              </button>
              {settingsOpen && <button aria-label="Fechar ajustes" className="fixed inset-0 z-30 cursor-default" onClick={() => setSettingsOpen(false)} />}
              {/* fica montado mesmo fechado: é ele que mantém a tela ligada */}
              <div className={`absolute right-0 top-full z-40 mt-2 w-72 rounded-xl bg-white py-2 shadow-xl ring-1 ring-zinc-200 ${settingsOpen ? '' : 'hidden'}`}>
                <p className="px-3 pb-1 text-xs text-zinc-500">Valem só para este aparelho.</p>
                <SwitchRow
                  icon={soundOn ? <Bell aria-hidden strokeWidth={1.75} className="h-4 w-4" /> : <BellOff aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
                  label="Som de pedido novo"
                  checked={soundOn}
                  onChange={toggleSound}
                />
                {!readOnly && <OrderPushRow key={storeId} storeId={storeId} />}
                <KeepScreenOnRow />
                <SwitchRow
                  icon={<Printer aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
                  label="Impressão automática"
                  note={autoPrintSince ? 'Imprime sozinho cada pedido que entra em preparo.' : undefined}
                  checked={!!autoPrintSince}
                  onChange={toggleAutoPrint}
                />
                <Link href="/painel/impressoras" className="block px-3 py-1.5 pl-9 text-sm text-brand underline">
                  Escolher impressoras
                </Link>
                <p className="mt-1 flex items-center gap-2.5 border-t border-zinc-100 px-3 pb-1 pt-3 text-sm">
                  <Columns3 aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-500" /> Colunas do quadro
                </p>
                <p className="px-3 pb-1 text-xs text-zinc-500">As desmarcadas ficam acima do quadro, com o total.</p>
                <ul className="px-1.5">
                  {COLUMNS.map((c) => (
                    <li key={c.status}>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-50">
                        <input
                          type="checkbox"
                          checked={visible.includes(c.status)}
                          disabled={visible.length === 1 && visible.includes(c.status)}
                          onChange={() => toggleColumn(c.status)}
                          className="h-4 w-4 accent-[var(--brand-primary)]"
                        />
                        <span className="flex-1">{c.title}</span>
                        <span className="text-xs text-zinc-500">{count(c.status)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </>
        )}
      </div>

      {error && <Alert>{error}</Alert>}

      {asList && !hideOrders && (
        <OrderList
          groups={Object.fromEntries(ALL_STATUSES.map((s) => [s, isFinished(s) ? ordersIn(s) : ordersIn(s).sort((a, b) => b.placedAt.localeCompare(a.placedAt))])) as Record<Stage, BoardOrder[]>}
          now={now}
          filter={listFilter}
          onFilter={setListFilter}
          isNew={(o) => newIds.has(o.id) && o.status === 'placed'}
          isBusy={(o) => busyIds.has(o.id)}
          readOnly={readOnly}
          onOpen={(o) => setDetail({ id: o.id })}
          onAdvance={advance}
          onAdd={addItems}
          onFinish={(o) => move(o, 'completed')}
        />
      )}

      {/* status escondidos do quadro: agrupados aqui, com o total; tocar abre a lista, e dá para soltar um card em cima */}
      {!asList && hiddenColumns.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {hiddenColumns.map((c) => {
            const n = count(c.status);
            const canDrop = mayDrop(c.status);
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
      {!asList && (
      <div className="-mx-4 flex gap-1 overflow-x-auto px-4 md:hidden">
        {shownColumns.map((c) => (
          <button
            key={c.status}
            onClick={() => setMobileColumn(c.status)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm ${
              mobileColumn === c.status ? 'bg-selected text-selected-contrast' : 'bg-white text-zinc-600 ring-1 ring-zinc-200'
            }`}
          >
            {c.title}
            <span className={`rounded-full px-1.5 text-xs ${mobileColumn === c.status ? 'bg-white/20' : 'bg-zinc-100'}`}>{count(c.status)}</span>
          </button>
        ))}
      </div>
      )}

      {!asList && (
        <div className="flex min-h-0 flex-1 gap-3">
          <div ref={boardRef} className="flex min-h-0 min-w-0 flex-1 flex-col md:flex-row md:gap-3 md:overflow-x-auto low:gap-2">
            {shownColumns.map((col) => {
              const finished = isFinished(col.status);
              const list = ordersIn(col.status);
              const canDrop = mayDrop(col.status);
              const thin = canThin(col.status) && !opened.includes(col.status);
              const dropZone = {
                onDragOver: (e: React.DragEvent) => {
                  if (!canDrop) return;
                  e.preventDefault();
                  setDragOver(col.status);
                },
                onDragLeave: () => setDragOver((s) => (s === col.status ? null : s)),
                onDrop: (e: React.DragEvent) => drop(e, col.status),
              };
              const tone = dragOver === col.status ? 'bg-brand/15 ring-2 ring-brand' : finished ? 'bg-zinc-100/60' : 'bg-zinc-200/60';
              return (
                <Fragment key={col.status}>
                  {/* vazia ou de finalizados: faixa fina, que também recebe o card arrastado */}
                  {thin && (
                    <button
                      {...dropZone}
                      onClick={() => toggleOpened(col.status)}
                      title={`Abrir ${col.title}`}
                      aria-label={`Abrir a coluna ${col.title}, ${list.length} ${list.length === 1 ? 'pedido' : 'pedidos'}`}
                      className={`hidden w-12 shrink-0 flex-col items-center gap-2 rounded-2xl py-3 transition hover:bg-zinc-200 md:flex ${tone} ${canDrop && dragOver !== col.status ? 'ring-1 ring-brand/50' : ''}`}
                    >
                      <ChevronsLeftRight aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-500" />
                      <span className="rounded-full bg-white px-2 text-xs font-medium text-zinc-700">{list.length}</span>
                      <span className="text-sm font-semibold text-zinc-700 [writing-mode:vertical-rl]">{col.title}</span>
                    </button>
                  )}
                  <section
                    {...dropZone}
                    className={`min-h-0 flex-col rounded-2xl p-2 transition ${mobileColumn === col.status ? 'flex flex-1' : 'hidden'} ${thin ? 'md:hidden' : 'md:flex md:min-w-[195px] md:flex-1'} ${tone} ${
                      // com poucas colunas, os finalizados não ficam espremidos
                      finished && shownColumns.length > 2 ? 'md:max-w-72' : ''
                    }`}
                  >
                    <header className="hidden items-center gap-2 px-1 pb-2 pt-1 md:flex">
                      <h2 className="font-semibold">{col.title}</h2>
                      <span className="rounded-full bg-white px-2 text-xs font-medium text-zinc-600">{list.length}</span>
                      {col.hint && <span className="min-w-0 truncate text-[11px] text-zinc-500">{col.hint}</span>}
                      {canThin(col.status) && (
                        <button onClick={() => toggleOpened(col.status)} aria-label={`Recolher ${col.title}`} title="Recolher" className="ml-auto rounded-md p-1 text-zinc-500 hover:bg-white hover:text-zinc-800">
                          <ChevronsRightLeft aria-hidden strokeWidth={1.75} className="h-4 w-4" />
                        </button>
                      )}
                    </header>
                    {/* coluna larga: os cards se dividem lado a lado */}
                    <div className="relative grid min-h-24 flex-1 content-start items-start gap-2 overflow-y-auto p-0.5 [scrollbar-color:rgb(0_0_0/0.25)_transparent] [scrollbar-width:thin] low:gap-1.5 md:grid-cols-[repeat(auto-fill,minmax(min(100%,195px),1fr))] min-[118rem]:grid-cols-[repeat(auto-fill,minmax(min(100%,235px),1fr))]">
                      {list.map((o) => card(o, finished))}
                      {list.length === 0 && <p className="col-span-full px-2 py-6 text-center text-xs text-zinc-500">Nenhum pedido</p>}
                    </div>
                  </section>
                </Fragment>
              );
            })}
          </div>
          {detailView}
        </div>
      )}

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

      {kitchenCheck && (
        <KitchenCheckModal
          {...kitchenCheck}
          onClose={() => setKitchenCheck(null)}
          onConfirm={() => {
            setKitchenCheck(null);
            move(kitchenCheck.order, kitchenCheck.to, true);
          }}
        />
      )}

      {receiving && (
        <ReceivePaymentModal
          order={receiving}
          storeId={storeId}
          onClose={() => setReceiving(null)}
          onPaid={(o) => {
            const paid = { ...receiving, ...o };
            setReceiving(null);
            setOrders((list) => list?.map((x) => (x.id === o.id ? { ...x, ...o } : x)) ?? null);
            move(paid, 'completed', true);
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

      {asList && detailView}
    </div>
  );
}
