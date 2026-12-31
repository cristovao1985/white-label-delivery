'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Bell, Receipt, X } from 'lucide-react';
import { Notifications } from '@/components/notifications';
import { api, auth, type StoreSummary } from '@/lib/api';
import { notify } from '@/lib/notify';
import { useScanner } from '@/lib/use-scanner';
import { CHANNEL, accountNumber, getBoardStore, openTabs, tabName, subscribeOrders, type BoardOrder, type OrderEvent } from '@/lib/orders';
import { can } from '@/lib/permissions';
import { PrintFailures } from '@/components/printers/print-failures';
import { onAutoPrintChange, printDue } from '@/lib/auto-print';
import { hasStations, recoverJobs } from '@/lib/printers';
import { printDueSlips } from '@/lib/table-slip';
import { WHATS_PATH, WHATS_SHOW_STORE, isWhatsEmbed } from '@/lib/whats-embed';
import { checkWhatsOrders, whatsOrderChanged, whatsReviewSoon } from '@/lib/whats-follow';
import { markWaiting, playStoreSound, setStoreSounds, setWaitingOrders, unlockSound } from '@/lib/order-sound';

interface Toast {
  key: string;
  storeId: string;
  storeName: string;
  number: number;
  channel: OrderEvent['channel'];
  /** pediram a conta: o que mostrar no lugar de pedido novo */
  bill?: string;
}

/** Tempo que o aviso fica na tela (o título da aba continua marcado até voltar para ela). */
const TOAST_MS = 20_000;

/**
 * Avisa de pedido novo em QUALQUER tela do painel (cardápio, relatórios, lojas…):
 * som, aviso na tela com "Ver pedido", contador no título da aba e notificação do navegador
 * quando a aba está em segundo plano (se o lojista permitir).
 * Escuta todas as lojas ativas; a loja aberta no quadro de pedidos já é avisada pelo próprio quadro.
 */
export function GlobalOrderAlerts() {
  const router = useRouter();
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  // lido na criação do estado: o componente começa vazio, então servidor e navegador não divergem
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );
  /** mesas abertas sem itens enquanto o painel estava aberto */
  const emptyTables = useRef(new Set<string>());
  const unseen = useRef(0);
  const baseTitle = useRef('');

  useEffect(() => {
    const load = () =>
      api<StoreSummary[]>('/stores')
        .then((list) => {
          const active = list.filter((s) => s.isActive);
          setStoreSounds(active);
          setStores((cur) => (cur.map((s) => s.id).join() === active.map((s) => s.id).join() ? cur : active));
          // "repetir até aceitar": começa sabendo quais pedidos já estão em Novos
          for (const s of active.filter((x) => x.alertRepeat))
            api<BoardOrder[]>(`/stores/${s.id}/orders/board`)
              .then((orders) => setWaitingOrders(s.id, orders.filter((o) => o.status === 'placed').map((o) => o.id)))
              .catch(() => undefined);
        })
        .catch(() => undefined);
    load();
    // som da loja mudou em Lojas → Dados
    window.addEventListener('dwl:stores-changed', load);
    return () => window.removeEventListener('dwl:stores-changed', load);
  }, []);

  // papel que ficou no meio do caminho quando o painel fechou
  useEffect(() => void recoverJobs(), []);

  // som: os navegadores só tocam depois de uma interação na página
  useEffect(() => {
    const unlock = () => unlockSound();
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, unlock, { once: true }));
    return () => events.forEach((e) => window.removeEventListener(e, unlock));
  }, []);

  // aba volta ao foco: limpa o contador do título
  useEffect(() => {
    const reset = () => {
      if (document.visibilityState !== 'visible' || !unseen.current) return;
      unseen.current = 0;
      document.title = baseTitle.current || document.title.replace(/^\(\d+\) Novo pedido! · /, '');
    };
    document.addEventListener('visibilitychange', reset);
    window.addEventListener('focus', reset);
    return () => {
      document.removeEventListener('visibilitychange', reset);
      window.removeEventListener('focus', reset);
    };
  }, []);

  useEffect(() => {
    if (!stores.length) return;
    const offs = stores.map((store) =>
      subscribeOrders(store.id, {
        // conectou (ou reconectou): imprime o que entrou em preparo enquanto estava fora
        onStatus: (ok) => {
          if (!ok) return;
          printDue(store.id, store.name);
          printDueSlips(store.id, store.name);
          if (isWhatsEmbed()) checkWhatsOrders(store.id);
        },
        onEvent: (e) => {
          // pedido entrou ou saiu de Novos (para o alarme que repete)
          markWaiting(store.id, e.orderId, e.status === 'placed');
          // impressão automática: pedido entrou em preparo
          // nos setores, também o que mudou depois: item somado, tirado ou pedido cancelado
          if (e.status === 'preparing' || (e.op === 'UPDATE' && hasStations())) printDue(store.id, store.name);
          // janela do WhatsApp: o cliente recebe a etapa nova na conversa
          if (isWhatsEmbed()) {
            whatsOrderChanged(e.orderId);
            if (e.status === 'completed') whatsReviewSoon(e.orderId, store.id, e.channel);
          }
          // pediram a conta de uma mesa: avisa quem recebe
          if (e.bill && can(auth.role, 'orders.manage') && !isWhatsEmbed()) {
            playStoreSound(store.id);
            const t: Toast = { key: `${e.orderId}-conta`, storeId: store.id, storeName: store.name, number: e.number, channel: e.channel, bill: e.tableLabel ? `Mesa ${e.tableLabel}` : `Pedido #${e.number}` };
            setToasts((list) => [t, ...list.filter((x) => x.key !== t.key)].slice(0, 4));
            setTimeout(() => setToasts((list) => list.filter((x) => x.key !== t.key)), TOAST_MS);
            return;
          }
          if (e.op === 'INSERT') printDueSlips(store.id, store.name);
          // mesa aberta sem itens não é pedido novo; o primeiro item dela é
          if (e.op === 'INSERT' && e.status === 'dispatch') {
            emptyTables.current.add(e.orderId);
            return;
          }
          const first = e.op === 'UPDATE' && (e.status === 'placed' || e.status === 'preparing') && emptyTables.current.delete(e.orderId);
          if (e.op !== 'INSERT' && !first) return;
          // o quadro aberto já avisa da própria loja
          if (getBoardStore() === store.id && ['/painel/pedidos', WHATS_PATH].some((p) => window.location.pathname.startsWith(p))) return;
          // barra lateral do WhatsApp: o pedido do WhatsApp foi lançado ali mesmo
          if (isWhatsEmbed() && e.channel === 'whatsapp' && e.status !== 'placed') return;
          playStoreSound(store.id);
          const t: Toast = { key: `${e.orderId}`, storeId: store.id, storeName: store.name, number: e.number, channel: e.channel };
          setToasts((list) => [t, ...list.filter((x) => x.key !== t.key)].slice(0, 4));
          setTimeout(() => setToasts((list) => list.filter((x) => x.key !== t.key)), TOAST_MS);

          if (document.visibilityState !== 'visible') {
            unseen.current += 1;
            // guarda o título original no primeiro aviso não visto
            if (unseen.current === 1) baseTitle.current = document.title.replace(/^\(\d+\) Novo pedido! · /, '');
            document.title = `(${unseen.current}) Novo pedido! · ${baseTitle.current}`;
            if ('Notification' in window && Notification.permission === 'granted') {
              const n = new Notification(`Novo pedido #${e.number}`, {
                body: `${store.name} · ${CHANNEL[e.channel]?.label ?? e.channel}`,
                tag: `pedido-${e.orderId}`,
              });
              n.onclick = () => {
                window.focus();
                router.push(`/painel/pedidos?loja=${store.id}`);
                n.close();
              };
            }
          }
        },
      }),
    );
    // ligou a impressão automática: confere na hora
    const offPrint = onAutoPrintChange(() => stores.forEach((s) => printDue(s.id, s.name)));
    return () => {
      offs.forEach((off) => off());
      offPrint();
    };
  }, [stores, router]);

  // comanda lida no caixa ou em qualquer outra tela: acha a conta e abre em Mesas (Pedidos e Mesas têm a própria leitura)
  const pathname = usePathname();
  const ownReader = pathname.startsWith('/painel/pedidos') || pathname === '/painel/mesas' || isWhatsEmbed() || !can(auth.role, 'orders.create');
  useScanner(async (code) => {
    if (!accountNumber(code)) return;
    try {
      const boards = await Promise.all(stores.map((s) => api<BoardOrder[]>(`/stores/${s.id}/orders/board`).then((list) => ({ id: s.id, order: openTabs(list, code)[0] }))));
      const found = boards.filter((b) => b.order);
      if (!found.length) return notify.warning(`${tabName(code)} sem conta aberta`, 'Confira o número ou se ela já foi paga.');
      if (found.length > 1) return notify.warning('Há contas com este número em mais de uma loja', 'Abra Mesas, escolha a loja e leia de novo.');
      localStorage.setItem('dwl.mesas.loja', found[0].id);
      router.push(`/painel/mesas?abrir=${found[0].order.id}`);
    } catch (e) {
      notify.warning('Não foi possível abrir a comanda', (e as Error).message);
    }
  }, !ownReader);

  async function askPermission() {
    if (!('Notification' in window)) return;
    setPermission(await Notification.requestPermission());
  }

  const showPermission = permission === 'default' && toasts.length > 0;
  return (
    <div className="pointer-events-none fixed right-3 top-3 z-[60] flex [&>*]:pointer-events-auto w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-2" aria-live="assertive">
      <PrintFailures />
      {toasts.map((t) => (
        <div key={t.key} role="alert" className="flex items-start gap-3 rounded-xl bg-zinc-900 p-3 text-white shadow-2xl ring-1 ring-white/10">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500">
            {t.bill ? <Receipt aria-hidden className="h-4 w-4" strokeWidth={2} /> : <Bell aria-hidden className="h-4 w-4" strokeWidth={2} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t.bill ? `${t.bill} pediu a conta` : `Novo pedido #${t.number}`}</p>
            <p className="truncate text-sm text-white/70">
              {t.bill ? t.storeName : `${t.storeName} · ${CHANNEL[t.channel]?.label ?? t.channel}`}
            </p>
            <button
              onClick={() => {
                setToasts((list) => list.filter((x) => x.key !== t.key));
                if (t.bill) {
                  localStorage.setItem('dwl.mesas.loja', t.storeId);
                  router.push('/painel/mesas');
                } else if (isWhatsEmbed()) window.dispatchEvent(new CustomEvent(WHATS_SHOW_STORE, { detail: t.storeId }));
                else router.push(`/painel/pedidos?loja=${t.storeId}`);
              }}
              className="mt-2 rounded-lg bg-white px-3 py-1 text-sm font-medium text-zinc-900 hover:bg-zinc-100"
            >
              {t.bill ? 'Ver mesas' : 'Ver pedido'}
            </button>
          </div>
          <button onClick={() => setToasts((list) => list.filter((x) => x.key !== t.key))} aria-label="Fechar aviso" className="rounded p-1 text-white/60 hover:text-white">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
      ))}
      {showPermission && (
        <button onClick={askPermission} className="rounded-xl bg-white px-3 py-2 text-left text-sm text-zinc-700 shadow-lg ring-1 ring-zinc-200 hover:bg-zinc-50">
          Ativar avisos do navegador, para saber de pedidos novos com o painel minimizado.
        </button>
      )}
      <Notifications />
    </div>
  );
}
