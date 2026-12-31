'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronLeft, Plus, Receipt, Search, Send, X } from 'lucide-react';
import { ProductSheet, Stepper } from '@/components/catalog/product-sheet';
import { ChangeTableModal } from '@/components/orders/change-table';
import { GramsInput } from '@/components/orders/grams-input';
import { MenuPizzaSheet, type PizzaStart } from '@/components/orders/menu-pizza-sheet';
import { PeopleStepper } from '@/components/orders/people-field';
import { Alert, Button, Field, Input, Modal } from '@/components/ui';
import { api, ApiError, formatBRL, optionLabel, paidGroupIds, parseBRL, type Menu, type Product, type StoreSummary } from '@/lib/api';
import { lineTotal } from '@/lib/cart';
import { notify } from '@/lib/notify';
import { billAsked, cleanTab, isEmptyTable, receivedCents, type BoardOrder, type OrderDetail } from '@/lib/orders';
import { fold, hasWords } from '@/lib/text';
import { WAITER_APP_PATH } from '@/lib/waiter-app';
import { qtyLabel } from '@/lib/weight';
import { readDraft, writeDraft, type DraftLine } from './draft';
import { saleDaysLabel, sellsNow } from '@/lib/sale-days';

const settled = (o: BoardOrder) => o.isPaid || o.paymentMethod === 'tab';
const STAGE: Record<string, string> = { placed: 'Enviado', preparing: 'Fazendo', dispatch: 'Servido' };
const menus = new Map<string, Menu>();

/** Uma mesa: a conta, o cardápio e o envio dos itens novos. */
export function WaiterOrder({
  store,
  table,
  orderId,
  orders,
  waiterId,
  connected,
  reload,
}: {
  store: StoreSummary;
  table: string | null;
  orderId: string | null;
  orders: BoardOrder[] | null;
  waiterId?: string;
  connected: boolean;
  reload: () => Promise<BoardOrder[]>;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const view = params.get('ver') === 'cardapio' ? 'menu' : params.get('ver') === 'enviar' ? 'send' : 'bill';
  /** quantas telas a pessoa abriu desde as mesas: depois de enviar, volta direto para lá */
  const depth = Number(params.get('n') ?? 0) || 0;
  const place = table ?? orderId!;
  const [lines, setLinesState] = useState<DraftLine[]>(() => readDraft(store.id, place));
  const [people, setPeople] = useState(0);
  const [menu, setMenu] = useState<Menu | null>(() => menus.get(store.id) ?? null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [billing, setBilling] = useState(false);
  const [moving, setMoving] = useState<BoardOrder | null>(null);

  const setLines = (f: (ls: DraftLine[]) => DraftLine[]) => setLinesState(f);
  useEffect(() => writeDraft(store.id, place, lines), [store.id, place, lines]);

  useEffect(() => {
    let alive = true;
    api<Menu>(`/stores/${store.id}/menu`)
      .then((m) => {
        menus.set(store.id, m);
        if (alive) setMenu(m);
      })
      .catch((e) => alive && !menus.has(store.id) && setError(e.message));
    return () => {
      alive = false;
    };
  }, [store.id]);

  const find = (list: BoardOrder[]) => list.filter((o) => (orderId ? o.id === orderId : !!o.tableLabel && cleanTab(o.tableLabel) === table));
  const here = find(orders ?? []);
  const title = table ? `Mesa ${table}` : (here[0]?.customerName ?? 'Pedido');
  const count = lines.reduce((n, l) => n + (l.soldByWeight ? 1 : l.quantity), 0);
  const total = lines.reduce((n, l) => n + lineTotal(l), 0);

  const url = (ver?: string, keep: { pedido?: string } = {}) => {
    const q = new URLSearchParams();
    if (table) q.set('mesa', table);
    if (keep.pedido ?? orderId) q.set('pedido', keep.pedido ?? orderId!);
    if (ver) q.set('ver', ver);
    q.set('n', String(depth + 1));
    return `${WAITER_APP_PATH}?${q}`;
  };
  const back = () => (depth ? router.back() : router.replace(WAITER_APP_PATH));
  const toTables = () => {
    if (!depth) return router.replace(WAITER_APP_PATH);
    window.history.go(-depth);
    // aba aberta direto nesta tela: não há para onde voltar
    setTimeout(() => window.location.search && router.replace(WAITER_APP_PATH), 600);
  };

  async function send() {
    if (sending || !lines.length) return;
    setSending(true);
    setError('');
    const items = lines.map((l) => ({
      ...(l.pizza ? { pizza: l.pizza } : { productId: l.productId }),
      quantity: l.quantity,
      ...(l.openPrice ? { priceCents: l.unitPriceCents } : {}),
      ...(l.notes.trim() ? { notes: l.notes.trim() } : {}),
      options: l.options.map((o) => ({ optionId: o.optionId, quantity: o.quantity })),
    }));
    try {
      // confere na hora: outro garçom ou o caixa pode ter aberto esta mesa agora há pouco
      const now = find(await reload()).filter((o) => !settled(o));
      if (now.length > 1) throw new ApiError(409, 'Esta mesa tem mais de uma conta aberta. Volte à mesa e toque em Adicionar na conta certa.');
      if (orderId && !now.length) throw new ApiError(409, 'Esta conta já foi paga ou encerrada. Volte às mesas.');
      if (now.length) await api(`/orders/${now[0].id}/items`, { method: 'POST', json: { items, ...(waiterId ? { waiterId } : {}) }, notify: `${title}: itens enviados`, ownError: true });
      else
        await api(`/stores/${store.id}/orders`, {
          method: 'POST',
          json: { channel: 'counter', type: 'dine_in', tableLabel: table, ...(people ? { people } : {}), ...(waiterId ? { waiterId } : {}), customer: {}, items },
          notify: `${title}: pedido enviado`,
          ownError: true,
        });
      writeDraft(store.id, place, []);
      setLinesState([]);
      void reload().catch(() => {});
      toTables();
    } catch (e) {
      // sem resposta da loja: pode ter chegado ou não
      setError(e instanceof ApiError ? e.message : 'A internet falhou no envio. Antes de tentar de novo, volte à mesa e veja se os itens já entraram.');
      setSending(false);
    }
  }

  /** o cliente sentou e ainda vai escolher: abre a conta para a comanda sair */
  async function openTable() {
    if (sending) return;
    setSending(true);
    setError('');
    try {
      await api(`/stores/${store.id}/tables/open`, { method: 'POST', json: { tableLabel: table, ...(waiterId ? { waiterId } : {}) }, notify: `${title} aberta`, ownError: true });
      void reload().catch(() => {});
      toTables();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'A internet falhou. Volte às mesas e veja se ela já abriu.');
      setSending(false);
    }
  }

  async function freeTable(o: BoardOrder) {
    if (billing) return;
    setBilling(true);
    setError('');
    try {
      await api(`/orders/${o.id}/free-table`, { method: 'POST', notify: `${title} liberada`, ownError: true });
      void reload().catch(() => {});
      toTables();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'A internet falhou. Tente de novo.');
      setBilling(false);
    }
  }

  async function askBill(o: BoardOrder, requested: boolean) {
    if (billing) return;
    setBilling(true);
    setError('');
    try {
      await api(`/orders/${o.id}/bill`, { method: 'PUT', json: { requested }, notify: requested ? 'Aviso enviado ao caixa' : 'Pedido de conta desfeito', ownError: true });
      await reload().catch(() => {});
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'A internet falhou. Tente de novo.');
    } finally {
      setBilling(false);
    }
  }

  const header = (label: string, sub?: string) => (
    <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-zinc-200 bg-white px-2 py-2">
      <button type="button" onClick={back} aria-label="Voltar" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
        <ChevronLeft aria-hidden className="h-6 w-6" />
      </button>
      <span className="min-w-0 flex-1">
        <h1 className="truncate text-lg font-semibold leading-tight">{label}</h1>
        {sub && <span className="block truncate text-sm text-zinc-600">{sub}</span>}
      </span>
      {!connected && <span className="rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-950">Sem conexão</span>}
    </header>
  );

  if (view === 'menu')
    return (
      <>
        {header(title, 'Escolha os itens')}
        {menu ? <Catalog menu={menu} lines={lines} onAdd={(l) => setLines((ls) => merge(ls, l))} /> : <p className="p-4 text-zinc-600">{error || 'Carregando o cardápio…'}</p>}
        <Bar>
          {!lines.length && table && orders && !here.some((o) => !settled(o)) ? (
            <div className="flex w-full flex-col gap-2">
              <Alert>{menu ? error : ''}</Alert>
              <Button variant="ghost" className="min-h-13 w-full text-base" disabled={sending} onClick={openTable}>
                {sending ? 'Abrindo…' : 'Só abrir a mesa, sem itens'}
              </Button>
            </div>
          ) : (
            <Button className="min-h-13 flex-1 justify-between! text-base" disabled={!lines.length} onClick={() => router.push(url('enviar'))}>
              <span>{lines.length ? `Conferir ${count} ${count === 1 ? 'item' : 'itens'}` : 'Toque nos itens para adicionar'}</span>
              {lines.length > 0 && <span>{formatBRL(total)}</span>}
            </Button>
          )}
        </Bar>
      </>
    );

  if (view === 'send')
    return (
      <>
        {header(title, 'Confira antes de enviar')}
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 p-4 pb-32">
          {lines.length === 0 && !sending && <p className="py-8 text-center text-zinc-600">Nenhum item escolhido.</p>}
          {lines.length > 0 && (
            <ul className="divide-y divide-zinc-200 rounded-2xl bg-white px-4 ring-1 ring-zinc-200">
              {lines.map((l) => (
                <li key={l.key} className="flex flex-col gap-2 py-3">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{l.name}</p>
                      {l.flavorNames?.map((n) => (
                        <p key={n} className="text-sm text-zinc-700">
                          {n}
                        </p>
                      ))}
                      {l.options.map((o) => (
                        <p key={o.optionId} className="text-sm text-zinc-600">
                          {o.quantity > 1 && `${o.quantity}x `}
                          {optionLabel(o)}
                        </p>
                      ))}
                      <p className="mt-0.5 text-sm font-medium">{formatBRL(lineTotal(l))}</p>
                    </div>
                    {l.soldByWeight ? (
                      <span className="flex items-center gap-2 font-medium">
                        {qtyLabel(l.quantity, true)}
                        <button type="button" aria-label={`Tirar ${l.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-300">
                          <X aria-hidden className="h-4 w-4" />
                        </button>
                      </span>
                    ) : (
                      <Stepper value={l.quantity} min={0} label={`Quantidade de ${l.name}`} disableAdd={l.quantity >= 99} onChange={(v) => setLines((ls) => (v <= 0 ? ls.filter((x) => x.key !== l.key) : ls.map((x) => (x.key === l.key ? { ...x, quantity: v } : x))))} />
                    )}
                  </div>
                  <Input aria-label={`Observação de ${l.name}`} value={l.notes} maxLength={200} placeholder="Observação (ex.: sem cebola)" onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, notes: e.target.value } : x)))} className="min-h-11 text-base" />
                </li>
              ))}
            </ul>
          )}
          {table && !here.some((o) => !settled(o)) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
              <span className="font-medium">
                Pessoas <span className="font-normal text-zinc-600">(opcional)</span>
              </span>
              <PeopleStepper value={people} onChange={setPeople} />
            </div>
          )}
        </main>
        <Bar>
          <div className="flex w-full flex-col gap-2">
            <Alert>{error}</Alert>
            <Button className="min-h-13 w-full justify-between! text-base" disabled={sending || !lines.length} onClick={send}>
              <span className="flex items-center gap-2">
                <Send aria-hidden className="h-5 w-5" /> {sending ? 'Enviando…' : 'Enviar pedido'}
              </span>
              <span>{formatBRL(total)}</span>
            </Button>
          </div>
        </Bar>
      </>
    );

  const openHere = here.filter((o) => !settled(o));
  const several = here.length > 1;
  return (
    <>
      {header(title, here[0]?.waiterName ? `Garçom: ${here[0].waiterName}` : undefined)}
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 p-4 pb-32">
        <Alert>{error}</Alert>
        {!orders && <p className="text-zinc-600">Carregando…</p>}
        {orders && !here.length && <p className="py-8 text-center text-zinc-600">{table ? 'Mesa livre.' : 'Esta conta já foi encerrada.'}</p>}
        {lines.length > 0 && (
          <button type="button" onClick={() => router.push(url('enviar'))} className="rounded-2xl border border-amber-400 bg-amber-50 p-4 text-left">
            <strong className="block">
              {count} {count === 1 ? 'item ainda não enviado' : 'itens ainda não enviados'}
            </strong>
            <span className="text-sm text-zinc-700">Toque para conferir e enviar.</span>
          </button>
        )}
        {here.map((o) => (
          <section key={o.id} className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
            <div className="flex items-center justify-between gap-3">
              <h2 className="min-w-0 truncate font-semibold">
                Pedido #{o.number}
                {!/^Mesa /.test(o.customerName) && ` · ${o.customerName}`}
              </h2>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${settled(o) ? 'bg-emerald-100 text-emerald-900' : 'bg-zinc-100 text-zinc-800'}`}>{o.isPaid ? 'Pago' : o.paymentMethod === 'tab' ? 'No fiado' : isEmptyTable(o) ? 'Mesa aberta' : (STAGE[o.status] ?? '')}</span>
            </div>
            {isEmptyTable(o) && <p className="text-zinc-700">O cliente ainda não pediu.</p>}
            <ul className="flex flex-col gap-2">
              {o.items.map((i) => (
                <li key={i.id} className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block">
                      <strong>{qtyLabel(i.quantity, !!i.soldByWeight)}</strong> {i.name}
                    </span>
                    {i.options.map((p, n) => (
                      <span key={n} className="block text-sm text-zinc-600">
                        {p.quantity > 1 && `${p.quantity}x `}
                        {optionLabel(p)}
                      </span>
                    ))}
                    {i.notes && <span className="block text-sm text-amber-900">{i.notes}</span>}
                  </span>
                  <span className="shrink-0 text-sm">{formatBRL(i.totalCents)}</span>
                </li>
              ))}
            </ul>
            <div className={`flex flex-col gap-1 border-t border-zinc-200 pt-3 text-sm ${isEmptyTable(o) ? 'hidden' : ''}`}>
              {!!o.serviceFeeCents && (
                <span className="flex justify-between">
                  <span>Taxa de serviço</span>
                  <span>{formatBRL(o.serviceFeeCents)}</span>
                </span>
              )}
              {!o.isPaid && receivedCents(o) > 0 && (
                <span className="flex justify-between">
                  <span>Já recebido</span>
                  <span>{formatBRL(receivedCents(o))}</span>
                </span>
              )}
              <span className="flex justify-between text-lg font-semibold">
                <span>Total</span>
                <span>{formatBRL(o.totalCents)}</span>
              </span>
              {(o.people ?? 0) > 1 && (
                <span className="text-zinc-700">
                  {o.people} pessoas, {formatBRL(Math.ceil(o.totalCents / o.people!))} para cada
                </span>
              )}
            </div>
            {billAsked(o) && (
              <div role="status" className="flex items-center justify-between gap-3 rounded-xl bg-red-50 px-3 py-2 ring-1 ring-red-600">
                <span>
                  <strong className="block text-red-900">Conta pedida</strong>
                  <span className="text-sm text-zinc-800">Aviso enviado ao caixa às {new Date(o.billRequestedAt!).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                </span>
                <button type="button" disabled={billing} onClick={() => askBill(o, false)} className="min-h-11 shrink-0 px-2 text-sm font-medium underline underline-offset-2">
                  Desfazer
                </button>
              </div>
            )}
            {!settled(o) && (
              <div className="flex flex-wrap gap-2">
                {isEmptyTable(o) && (
                  <Button variant="ghost" className="min-h-11 flex-1" disabled={billing} onClick={() => freeTable(o)}>
                    <X aria-hidden className="h-4 w-4" /> Liberar mesa
                  </Button>
                )}
                {!billAsked(o) && !isEmptyTable(o) && (
                  <Button variant="ghost" className="min-h-11 flex-1" disabled={billing || lines.length > 0} onClick={() => askBill(o, true)}>
                    <Receipt aria-hidden className="h-4 w-4" /> Pedir a conta
                  </Button>
                )}
                {several && (
                  <Button className="min-h-11 flex-1" onClick={() => router.push(url('cardapio', { pedido: o.id }))}>
                    <Plus aria-hidden className="h-4 w-4" /> Adicionar nesta
                  </Button>
                )}
                <Button variant="ghost" className="min-h-11 flex-1" onClick={() => setMoving(o)}>
                  <ArrowLeftRight aria-hidden className="h-4 w-4" /> Trocar de mesa
                </Button>
              </div>
            )}
          </section>
        ))}
        {here.length > 0 && <p className="text-center text-sm text-zinc-600">Para receber, tirar item ou dar desconto, fale com o caixa.</p>}
      </main>
      {orders && (table || openHere.length > 0) && openHere.length < 2 && (
        <Bar>
          <Button className="min-h-13 flex-1 text-base" onClick={() => router.push(url('cardapio'))}>
            <Plus aria-hidden className="h-5 w-5" /> {openHere.length ? 'Adicionar itens' : 'Novo pedido'}
          </Button>
        </Bar>
      )}
      {moving && (
        <ChangeTableModal
          order={moving as OrderDetail}
          onClose={() => setMoving(null)}
          onSaved={() => {
            setMoving(null);
            void reload().catch(() => {});
            toTables();
          }}
        />
      )}
    </>
  );
}

/** Mesmo item, sem escolhas nem observação: soma na mesma linha. */
function merge(ls: DraftLine[], l: Omit<DraftLine, 'key'>): DraftLine[] {
  const plain = !l.pizza && !l.options.length && !l.notes && !l.openPrice && !l.soldByWeight;
  const same = plain && ls.find((x) => x.productId === l.productId && !x.options.length && !x.notes && !x.openPrice);
  if (same) return ls.map((x) => (x === same ? { ...x, quantity: Math.min(99, x.quantity + l.quantity) } : x));
  return [...ls, { ...l, key: crypto.randomUUID() }];
}

function Bar({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-x-0 bottom-0 z-20 flex border-t border-zinc-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"><div className="mx-auto flex w-full max-w-3xl">{children}</div></div>;
}

function Catalog({ menu, lines, onAdd }: { menu: Menu; lines: DraftLine[]; onAdd: (l: Omit<DraftLine, 'key'>) => void }) {
  const categories = useMemo(() => menu.categories.filter((c) => c.products.length), [menu]);
  const paidGroups = useMemo(() => paidGroupIds(menu.optionGroups), [menu]);
  const [categoryId, setCategoryId] = useState('');
  const [search, setSearch] = useState('');
  const [pizza, setPizza] = useState<PizzaStart | null>(null);
  const [picking, setPicking] = useState<Product | null>(null);
  const [price, setPrice] = useState<{ product: Product; value: string } | null>(null);
  const active = categoryId || categories[0]?.id;
  const term = fold(search.trim());
  const rank = (p: Product) => (fold(p.name).startsWith(term) ? 0 : 1);
  const shown = term
    ? categories
        .map((c) => ({ ...c, products: c.products.filter((p) => hasWords(p.name, term)).sort((a, b) => rank(a) - rank(b)) }))
        .filter((c) => c.products.length)
        .sort((a, b) => rank(a.products[0]) - rank(b.products[0]))
    : categories.filter((c) => c.id === active);
  const qtyOf = (id: string) => lines.reduce((n, l) => n + (l.productId === id || l.pizza?.flavorIds.includes(id) ? (l.soldByWeight ? 1 : l.quantity) : 0), 0);
  const added = (l: Omit<DraftLine, 'key'>) => {
    onAdd(l);
    navigator.vibrate?.(30);
  };

  function pick(kind: string | undefined, categoryOf: string, p: Product) {
    if (!p.isAvailable) return notify.warning(`${p.name} está esgotado`);
    if (p.offToday) return notify.warning(`${p.name}: ${saleDaysLabel(p.saleDays).toLowerCase()}`);
    if (kind === 'pizza') return setPizza({ categoryId: categoryOf, flavorId: p.id });
    if (p.openPrice) return setPrice({ product: p, value: '' });
    if (p.optionGroupIds.length || p.soldByWeight) return setPicking(p);
    added({ productId: p.id, name: p.name, imageUrl: p.imageUrl, unitPriceCents: p.promoPriceCents ?? p.priceCents, quantity: 1, notes: '', options: [] });
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col pb-28">
      <div className="sticky top-[3.75rem] z-10 flex flex-col gap-2 border-b border-zinc-200 bg-zinc-100 px-4 py-2.5">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-500" />
          <Input type="search" aria-label="Buscar item" placeholder="Buscar item" value={search} onChange={(e) => setSearch(e.target.value)} className="min-h-12 w-full pl-10! text-base" />
        </div>
        {!term && (
          <nav aria-label="Categorias" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-current={c.id === active ? 'true' : undefined}
                onClick={() => {
                  setCategoryId(c.id);
                  window.scrollTo(0, 0);
                }}
                className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-medium ${c.id === active ? 'bg-zinc-900 text-white' : 'bg-white ring-1 ring-zinc-300'}`}
              >
                {c.name}
              </button>
            ))}
          </nav>
        )}
      </div>
      {shown.map((c) => (
        <section key={c.id}>
          {term && <h2 className="px-4 pb-1 pt-3 text-sm font-semibold text-zinc-700">{c.name}</h2>}
          <ul className="divide-y divide-zinc-200 bg-white">
            {c.products.map((p) => {
              const n = qtyOf(p.id);
              const prices = Object.entries({ ...p.sizePrices, ...p.sizePromoPrices }).map(([, v]) => v);
              const from = c.kind === 'pizza' ? (prices.length ? Math.min(...prices) : null) : (p.promoPriceCents ?? p.priceCents);
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => pick(c.kind, c.id, p)} className={`flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-zinc-100 ${sellsNow(p) ? '' : 'opacity-60'}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{p.name}</span>
                      <span className="block text-sm text-zinc-600">
                        {!sellsNow(p) ? (p.isAvailable ? saleDaysLabel(p.saleDays) : 'Esgotado') : p.openPrice ? 'Valor na hora' : from === null ? '' : `${c.kind === 'pizza' || p.optionGroupIds.some((id) => paidGroups.has(id)) ? 'a partir de ' : ''}${formatBRL(from)}${p.soldByWeight ? ' / 100 g' : ''}`}
                      </span>
                    </span>
                    <span className={`flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full px-2 font-semibold ${n ? 'bg-brand text-brand-contrast' : 'bg-zinc-100 text-zinc-800'}`}>
                      {n || <Plus aria-hidden className="h-5 w-5" />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!shown.length && <p className="p-8 text-center text-zinc-600">{term ? 'Não achamos esse item.' : 'O cardápio está vazio.'}</p>}

      {pizza && (
        <MenuPizzaSheet
          menu={menu}
          pick={pizza}
          onClose={() => setPizza(null)}
          onAdd={(l) => {
            added(l);
            setPizza(null);
          }}
        />
      )}
      {picking && (
        <ProductSheet
          product={picking}
          groups={picking.optionGroupIds.map((id) => menu.optionGroups.find((g) => g.id === id)).filter((g): g is NonNullable<typeof g> => !!g)}
          canOrder
          weightInput={(w) => <GramsInput {...w} label="Peso em gramas" autoFocus />}
          onClose={() => setPicking(null)}
          onAdd={(l) => {
            added(l);
            setPicking(null);
          }}
        />
      )}
      {price && (
        <Modal
          title={`Valor de ${price.product.name}`}
          onClose={() => setPrice(null)}
          footer={
            <Button type="submit" form="valor-item" disabled={parseBRL(price.value) <= 0}>
              Adicionar
            </Button>
          }
        >
          <form
            id="valor-item"
            onSubmit={(e) => {
              e.preventDefault();
              const p = price.product;
              added({ productId: p.id, name: p.name, imageUrl: p.imageUrl, unitPriceCents: parseBRL(price.value), quantity: 1, notes: '', options: [], openPrice: true });
              setPrice(null);
            }}
          >
            <Field label="Valor (R$)" hint="Ex.: o valor da balança no self-service">
              <Input autoFocus inputMode="decimal" placeholder="0,00" value={price.value} onChange={(e) => setPrice({ ...price, value: e.target.value })} className="min-h-12 text-base" />
            </Field>
          </form>
        </Modal>
      )}
    </main>
  );
}
