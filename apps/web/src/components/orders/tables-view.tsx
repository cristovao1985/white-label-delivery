'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Receipt, Search, Users, X } from 'lucide-react';
import { AutoSlipHint } from '@/components/tabs/auto-slip-hint';
import { WaiterPhoneModal } from '@/components/waiters/waiter-phone';
import { OrderDetailModal } from '@/components/orders/order-detail';
import { Alert, Button, Field, Input, Modal, Select } from '@/components/ui';
import { api, formatBRL, type StoreSummary } from '@/lib/api';
import { notify } from '@/lib/notify';
import { useReturnFocus } from '@/lib/use-return-focus';
import { markRead, useScanner } from '@/lib/use-scanner';
import { accountNumber, billAsked, cleanTab, isEmptyTable, matchesSearch, minutesSince, openTabs, receivedCents, subscribeOrders, tabName, type BoardOrder } from '@/lib/orders';
import { useCan } from '@/lib/permissions';

/** loja escolhida nesta tela (lembrada no aparelho) */
const STORE_KEY = 'dwl.mesas.loja';

const isOpen = (o: BoardOrder) => o.type === 'dine_in' && o.status !== 'completed' && o.status !== 'cancelled';
/** nada mais a cobrar agora: pago ou no fiado */
const settled = (o: BoardOrder) => o.isPaid || o.paymentMethod === 'tab';
const owed = (o: BoardOrder) => (settled(o) ? 0 : o.totalCents - receivedCents(o));
const sum = (list: BoardOrder[], f: (o: BoardOrder) => number) => list.reduce((n, o) => n + f(o), 0);
const byLabel = new Intl.Collator('pt-BR', { numeric: true });

function since(iso: string, now: number) {
  const m = minutesSince(iso, now);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
}

export function TablesView() {
  const router = useRouter();
  const can = useCan();
  const canSetUp = can('stores');
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [orders, setOrders] = useState<BoardOrder[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  /** mesa com mais de um pedido: escolher qual abrir */
  const [choosing, setChoosing] = useState<string | null>(null);
  const [counting, setCounting] = useState(false);
  const [phone, setPhone] = useState(false);

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((list) => {
        const active = list.filter((s) => s.isActive);
        const saved = localStorage.getItem(STORE_KEY);
        // comanda lida em outra tela do painel
        const id = new URLSearchParams(window.location.search).get('abrir');
        if (id) {
          setDetailId(id);
          window.history.replaceState(null, '', window.location.pathname);
        }
        setStores(active);
        setStoreId(active.find((s) => s.id === saved)?.id ?? active[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  const current = useRef('');
  const load = useCallback(() => {
    if (!storeId) return;
    api<BoardOrder[]>(`/stores/${storeId}/orders/board`)
      .then((list) => {
        // trocou de loja enquanto a resposta vinha
        if (current.current !== storeId) return;
        setOrders(list.filter(isOpen));
        setError('');
      })
      .catch((e) => current.current === storeId && setError(e.message));
  }, [storeId]);

  // ao vivo: o que outro aparelho lança aparece aqui
  useEffect(() => {
    if (!storeId) return;
    current.current = storeId;
    load();
    let wait: ReturnType<typeof setTimeout> | undefined;
    const stop = subscribeOrders(storeId, {
      onStatus: (ok) => {
        setConnected(ok);
        if (ok) load();
      },
      onEvent: () => {
        clearTimeout(wait);
        wait = setTimeout(load, 250);
      },
    });
    const clock = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearTimeout(wait);
      clearInterval(clock);
      stop();
    };
  }, [storeId, load]);

  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  useReturnFocus(searchRef);

  /** comanda lida ou número digitado: abre a conta; devolve false se não há conta aberta */
  function openCode(code: string) {
    const found = openTabs(orders ?? [], code);
    if (!found.length) return false;
    setQuery('');
    setChoosing(null);
    if (found.length === 1) setDetailId(found[0].id);
    else setChoosing(cleanTab(code));
    return true;
  }
  const notOpen = (code: string) => notify.warning(`${tabName(code)} sem conta aberta`, 'Confira o número ou se ela já foi paga.');
  // comanda lida no leitor USB: abre a conta sem clicar em nada
  useScanner((code) => {
    if (!openCode(code)) notOpen(code);
  }, !!orders && !detailId && !counting && !phone);

  if (!stores) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando…</p>;
  const store = stores.find((s) => s.id === storeId);
  if (!store) return <p className="text-zinc-600">Cadastre uma loja para usar as mesas.</p>;

  const count = store.tableCount ?? 0;
  const open = orders ?? [];
  const at = new Map<string, BoardOrder[]>();
  for (const o of open) {
    if (!o.tableLabel) continue;
    const label = cleanTab(o.tableLabel);
    at.set(label, [...(at.get(label) ?? []), o]);
  }
  const numbered = Array.from({ length: count }, (_, i) => String(i + 1));
  const others = [...at.keys()].filter((l) => !numbered.includes(l)).sort(byLabel.compare);
  const unlabeled = open.filter((o) => !o.tableLabel);
  const busy = numbered.filter((l) => at.has(l)).length;
  const due = sum(open, owed);
  const asking = open.filter(billAsked).length;

  const pick = (label: string) => {
    const list = at.get(label) ?? [];
    if (!list.length) router.push(`/painel/pedidos/novo?loja=${storeId}&mesa=${encodeURIComponent(label)}&volta=mesas`);
    else if (list.length === 1) setDetailId(list[0].id);
    else setChoosing(label);
  };
  // busca: número mostra as mesas que começam com ele (ou o pedido); texto procura cliente, garçom, item…
  const term = query.trim();
  const digits = /^\d+$/.test(term);
  const hit = (o: BoardOrder) => (digits ? String(o.number) === term : matchesSearch(o, term) || (o.waiterName ?? '').toLowerCase().includes(term.toLowerCase()));
  const show = (label: string) => !term || (digits && label.startsWith(cleanTab(term))) || (at.get(label) ?? []).some(hit);
  const shownTables = numbered.filter(show);
  const shownOthers = others.filter(show);
  const shownLoose = unlabeled.filter((o) => !term || hit(o));

  /** Enter: abre o que foi digitado, ou o único resultado */
  function submitSearch() {
    if (!term || !orders) return;
    if (openCode(term)) return;
    const only = [...shownTables, ...shownOthers];
    const label = digits ? numbered.find((l) => l === cleanTab(term)) : only.length === 1 && !shownLoose.length ? only[0] : undefined;
    if (label) {
      setQuery('');
      return pick(label);
    }
    if (shownLoose.length === 1 && !only.length) {
      setQuery('');
      return setDetailId(shownLoose[0].id);
    }
    if (digits && only.length + shownLoose.length === 1) {
      setQuery('');
      return shownLoose.length ? setDetailId(shownLoose[0].id) : pick(only[0]);
    }
    if (digits) {
      notOpen(term);
      setQuery('');
    }
  }
  const detail = open.find((o) => o.id === detailId);
  const replace = (o: BoardOrder) => setOrders((list) => (list ?? []).map((x) => (x.id === o.id ? { ...x, ...o } : x)).filter(isOpen));

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-2 md:gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">Mesas</h1>
        {stores.length > 1 ? (
          <Select
            value={storeId}
            aria-label="Loja"
            className="w-44 md:w-56"
            onChange={(e) => {
              localStorage.setItem(STORE_KEY, e.target.value);
              setOrders(null);
              setStoreId(e.target.value);
            }}
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        ) : (
          <span className="text-zinc-500">{store.name}</span>
        )}
        <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {canSetUp && (
            <Button variant="ghost" onClick={() => setPhone(true)}>
              Garçom no celular
            </Button>
          )}
          {canSetUp && count > 0 && (
            <Button variant="ghost" onClick={() => setCounting(true)}>
              Quantas mesas
            </Button>
          )}
          <Link href={`/painel/pedidos/novo?loja=${storeId}&volta=mesas`}>
            <Button>+ Novo pedido</Button>
          </Link>
        </span>
      </header>

      <Alert>{error}</Alert>
      {!connected && !error && <p className="text-sm text-amber-800">Sem conexão ao vivo. Tentando de novo…</p>}

      {orders && (count > 0 || open.length > 0) && (
        <p className="text-sm text-zinc-700">
          {count > 0 && (
            <>
              <strong className="text-zinc-950">{busy}</strong> {busy === 1 ? 'ocupada' : 'ocupadas'} · <strong className="text-zinc-950">{count - busy}</strong> {count - busy === 1 ? 'livre' : 'livres'} ·{' '}
            </>
          )}
          <strong className="text-zinc-950">{formatBRL(due)}</strong> a receber no salão
          {asking > 0 && (
            <>
              {' · '}
              <strong className="text-red-800">{asking === 1 ? '1 conta pedida' : `${asking} contas pedidas`}</strong>
            </>
          )}
        </p>
      )}

      {(count > 0 || open.length > 0) && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-40 max-w-md flex-1">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => {
                const code = e.target.value.trim();
                if (!accountNumber(code)) return setQuery(e.target.value);
                // comanda impressa: abre sem esperar o Enter do leitor
                markRead();
                setQuery('');
                if (!openCode(code)) notOpen(code);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQuery('');
                if (e.key === 'Enter') submitSearch();
              }}
              placeholder="Buscar: mesa, cliente, garçom, item…"
              aria-label="Buscar mesas"
              className="h-10 w-full rounded-xl bg-white pl-9 pr-9 text-sm shadow-sm ring-1 ring-zinc-200 outline-none focus:ring-2 focus:ring-brand [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Limpar busca" className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800">
                <X aria-hidden className="h-4 w-4" />
              </button>
            )}
          </div>
          {term && !shownTables.length && !shownOthers.length && !shownLoose.length && <span role="status" className="text-sm text-zinc-700">Nenhuma mesa encontrada</span>}
        </div>
      )}

      {!orders && !error && <p className="text-zinc-500">Carregando…</p>}

      {orders && count > 0 && can('orders.manage') && <AutoSlipHint storeId={storeId} />}

      {orders && count === 0 && (
        <div className="flex flex-col items-start gap-3 rounded-2xl bg-white p-5 ring-1 ring-zinc-200">
          <div>
            <h2 className="font-semibold">Veja o salão inteiro de uma vez</h2>
            <p className="mt-1 max-w-xl text-sm text-zinc-700">
              Informe quantas mesas a loja tem. Elas aparecem aqui numeradas, com quem está em cada uma, há quanto tempo e quanto falta pagar.
              {!canSetUp && ' Quem informa é o gerente ou o dono.'}
            </p>
          </div>
          {canSetUp && <Button onClick={() => setCounting(true)}>Informar as mesas</Button>}
        </div>
      )}

      {orders && shownTables.length > 0 && <Grid labels={shownTables} at={at} now={now} onPick={pick} />}

      {shownOthers.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">{count > 0 ? 'Comandas e outras mesas' : 'Mesas e comandas abertas'}</h2>
          <Grid labels={shownOthers} at={at} now={now} onPick={pick} />
        </section>
      )}

      {shownLoose.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">Sem número de mesa</h2>
          <div className={GRID}>
            {shownLoose.map((o) => (
              <Tile key={o.id} title={o.customerName} small list={[o]} now={now} onClick={() => setDetailId(o.id)} />
            ))}
          </div>
        </section>
      )}

      {choosing && (
        <Modal title={`Mesa ${choosing}: ${at.get(choosing)?.length ?? 0} pedidos abertos`} onClose={() => setChoosing(null)}>
          <ul className="flex flex-col gap-2">
            {(at.get(choosing) ?? []).map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => {
                    setChoosing(null);
                    setDetailId(o.id);
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-zinc-200 px-4 py-3 text-left hover:border-zinc-400"
                >
                  <span className="min-w-0">
                    <strong>#{o.number}</strong> {o.customerName}
                  </span>
                  <span className="shrink-0 font-medium">{o.isPaid ? 'Pago' : formatBRL(owed(o))}</span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {detailId && (
        <OrderDetailModal
          orderId={detailId}
          storeName={store.name}
          version={detail?.updatedAt}
          onClose={() => setDetailId(null)}
          onChanged={(o) => {
            replace(o);
            if (!isOpen(o)) setDetailId(null);
          }}
        />
      )}

      {phone && <WaiterPhoneModal usesWaiters={!!store.useWaiters} onClose={() => setPhone(false)} />}

      {counting && (
        <TableCountModal
          store={store}
          onClose={() => setCounting(false)}
          onSaved={(n) => {
            setStores((list) => (list ?? []).map((s) => (s.id === store.id ? { ...s, tableCount: n } : s)));
            setCounting(false);
          }}
        />
      )}
    </div>
  );
}

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3';

function Grid({ labels, at, now, onPick }: { labels: string[]; at: Map<string, BoardOrder[]>; now: number; onPick: (label: string) => void }) {
  return (
    <div className={GRID}>
      {labels.map((l) => (
        <Tile key={l} title={l} list={at.get(l) ?? []} now={now} onClick={() => onPick(l)} />
      ))}
    </div>
  );
}

function Tile({ title, small, list, now, onClick }: { title: string; small?: boolean; list: BoardOrder[]; now: number; onClick: () => void }) {
  const box = 'flex min-h-32 flex-col rounded-2xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
  if (!list.length) {
    return (
      <button type="button" onClick={onClick} aria-label={`Mesa ${title}, livre: abrir pedido`} className={`${box} border-dashed border-zinc-300 bg-white hover:border-zinc-500`}>
        <span className="text-2xl font-semibold text-zinc-600">{title}</span>
        <span className="mt-auto text-sm text-zinc-600">Livre</span>
      </button>
    );
  }
  const people = sum(list, (o) => o.people ?? 0);
  const paid = list.every(settled);
  const asked = list.find(billAsked);
  const received = sum(list, receivedCents);
  const oldest = list.reduce((a, b) => (a.placedAt < b.placedAt ? a : b));
  // o nome só ajuda quando não é o da própria mesa
  const name = small ? null : list.map((o) => o.customerName).find((n) => !/^(Mesa |Consumo no balcão)/.test(n));
  const waiter = list.find((o) => o.waiterName)?.waiterName;
  return (
    <button type="button" onClick={onClick} className={`${box} ${asked ? 'border-red-600 bg-red-50 ring-2 ring-red-600 hover:bg-red-100' : paid ? 'border-emerald-300 bg-emerald-50 hover:border-emerald-500' : 'border-amber-300 bg-amber-50 hover:border-amber-500'}`}>
      <span className="flex w-full items-start justify-between gap-2">
        <span className={`min-w-0 break-words font-semibold text-zinc-950 ${small ? 'line-clamp-2 text-base' : 'text-2xl'}`}>{title}</span>
        <span className="shrink-0 pt-1 text-xs text-zinc-700">{since(oldest.placedAt, now)}</span>
      </span>
      {asked && (
        <span className="my-1 inline-flex w-fit items-center gap-1.5 rounded-md bg-red-700 px-2 py-1 text-sm font-semibold text-white">
          <Receipt aria-hidden className="h-4 w-4" />
          Pediu a conta
        </span>
      )}
      {name && <span className="line-clamp-1 w-full text-sm text-zinc-800">{name}</span>}
      <span className="flex w-full flex-wrap gap-x-2 text-xs text-zinc-700">
        <span className="font-medium">{list.some((o) => o.status !== 'dispatch') ? 'Fazendo' : list.every(isEmptyTable) ? 'Aguardando pedido' : 'Consumindo'}</span>
        {people > 0 && (
          <span className="inline-flex items-center gap-1">
            <Users aria-hidden className="h-3.5 w-3.5" />
            {people} {people === 1 ? 'pessoa' : 'pessoas'}
          </span>
        )}
        {waiter && <span className="line-clamp-1">{waiter}</span>}
        {list.length > 1 && <span>{list.length} pedidos</span>}
      </span>
      <span className="mt-auto w-full pt-2">
        {list.every(isEmptyTable) ? (
          <span className="text-sm font-medium text-zinc-700">Sem itens</span>
        ) : paid ? (
          <span className="text-sm font-semibold text-emerald-900">{list.some((o) => !o.isPaid) ? 'No fiado: concluir' : 'Pago: concluir'}</span>
        ) : (
          <>
            <span className="block font-semibold text-zinc-950">{formatBRL(sum(list, owed))}</span>
            {asked && minutesSince(asked.billRequestedAt!, now) > 0 && <span className="block text-xs font-medium text-red-900">esperando a conta há {since(asked.billRequestedAt!, now)}</span>}
            {received > 0 && <span className="block text-xs text-zinc-700">já recebido {formatBRL(received)}</span>}
          </>
        )}
      </span>
    </button>
  );
}

function TableCountModal({ store, onClose, onSaved }: { store: StoreSummary; onClose: () => void; onSaved: (n: number) => void }) {
  const [value, setValue] = useState(store.tableCount ? String(store.tableCount) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const n = Number(value || 0);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || n > 300) return;
    setBusy(true);
    setError('');
    try {
      await api(`/stores/${store.id}`, { method: 'PATCH', json: { tableCount: n }, notify: 'Mesas salvas' });
      onSaved(n);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Mesas · ${store.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" form="quantas-mesas" disabled={busy || value === '' || n > 300}>
            {busy ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <form id="quantas-mesas" onSubmit={save} className="flex flex-col gap-4">
        <Field label="Quantas mesas a loja tem?" hint="Elas aparecem numeradas a partir do 1. Até 300; zero esconde as mesas.">
          <Input autoFocus inputMode="numeric" value={value} placeholder="Ex.: 12" onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        </Field>
        <Alert>{error}</Alert>
      </form>
    </Modal>
  );
}
