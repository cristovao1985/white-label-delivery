'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { KeyRound, LogOut, Menu as MenuIcon, Store as StoreIcon, UserRound } from 'lucide-react';
import { ChangePasswordModal } from '@/components/change-password-modal';
import { InstallAppButton, PwaSetup } from '@/components/install-app';
import { Notifications } from '@/components/notifications';
import { Alert, Button, Field, Input, Modal, PasswordInput } from '@/components/ui';
import { api, auth, formatBRL, type StoreSummary } from '@/lib/api';
import { leaveStaffPush } from '@/lib/push';
import { BrandProvider, useBrand } from '@/lib/brand';
import { accountNumber, billAsked, cleanTab, isEmptyTable, minutesSince, openTabs, tabName, receivedCents, subscribeOrders, type BoardOrder } from '@/lib/orders';
import { can } from '@/lib/permissions';
import { WAITER_APP_NAME, WAITER_APP_PATH } from '@/lib/waiter-app';
import type { Waiter } from '@/lib/waiters';
import { ScanButton, ScanTabModal, useCanScan } from './scan-tab';
import { WaiterOrder } from './waiter-order';

const LOGIN_KEY = 'dwl.garcom.login';
const STORE_KEY = 'dwl.garcom.loja';
/** quem é o garçom, quando o WhatsApp do login não está no cadastro de garçons */
const WHO_KEY = 'dwl.garcom.quem';

export const isOpen = (o: BoardOrder) => o.type === 'dine_in' && o.status !== 'completed' && o.status !== 'cancelled';
export const settled = (o: BoardOrder) => o.isPaid || o.paymentMethod === 'tab';
const owed = (o: BoardOrder) => (settled(o) ? 0 : o.totalCents - receivedCents(o));
const collator = new Intl.Collator('pt-BR', { numeric: true });

export function WaiterApp() {
  // null no servidor; no navegador, tem sessão ou não
  const token = useSyncExternalStore(auth.subscribe, () => !!auth.token, () => null);
  const mustChange = useSyncExternalStore(auth.subscribe, () => auth.mustChangePassword, () => false);
  const role = useSyncExternalStore(auth.subscribe, () => auth.role, () => null);
  if (token === null) return null;
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-zinc-100">
      <PwaSetup />
      <Notifications />
      {!token ? (
        <Login />
      ) : (
        <BrandProvider>
          {mustChange ? <ChangePasswordModal forced /> : can(role, 'orders.create') ? <Floor /> : <NoAccess />}
        </BrandProvider>
      )}
    </div>
  );
}

async function signOut() {
  await leaveStaffPush();
  auth.clear();
  // recarrega limpo: outra pessoa pode entrar neste aparelho
  window.location.href = WAITER_APP_PATH;
}

function NoAccess() {
  return (
    <main className="m-auto flex max-w-sm flex-col gap-4 p-6 text-center">
      <p className="text-zinc-800">Seu perfil não lança pedidos. Peça ao dono para mudar para Garçom / Balcão, em Equipe.</p>
      <Button onClick={signOut}>Entrar com outro acesso</Button>
    </main>
  );
}

function Login() {
  const [form, setForm] = useState(() => ({ login: localStorage.getItem(LOGIN_KEY) ?? '', password: '' }));
  const [choices, setChoices] = useState<{ slug: string; name: string }[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function enter(tenantSlug?: string) {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ accessToken?: string; choose?: { slug: string; name: string }[] }>('/auth/login', { method: 'POST', json: { ...form, remember: true, ...(tenantSlug ? { tenantSlug } : {}) } });
      if (r.choose) {
        setChoices(r.choose);
        setBusy(false);
        return;
      }
      localStorage.setItem(LOGIN_KEY, form.login.trim());
      auth.set(r.accessToken!);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="m-auto flex w-full max-w-sm flex-col gap-5 p-6">
      <div>
        <h1 className="text-2xl font-semibold">{choices ? 'Em qual negócio?' : WAITER_APP_NAME}</h1>
        {!choices && <p className="mt-1 text-zinc-600">Entre com o acesso que a loja criou para você.</p>}
      </div>
      {choices ? (
        <div className="flex flex-col gap-3">
          {choices.map((c) => (
            <Button key={c.slug} variant="ghost" className="min-h-12" disabled={busy} onClick={() => enter(c.slug)}>
              {c.name}
            </Button>
          ))}
          <Alert>{error}</Alert>
          <button type="button" className="min-h-11 text-sm text-zinc-600" onClick={() => setChoices(null)}>
            Voltar
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void enter();
          }}
          className="flex flex-col gap-4 rounded-2xl bg-white p-5 ring-1 ring-zinc-200"
        >
          <Field label="WhatsApp ou e-mail">
            <Input required value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} autoComplete="username" autoCapitalize="none" placeholder="(87) 99999-0000" className="min-h-12 text-base" />
          </Field>
          <Field label="Senha">
            <PasswordInput required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="min-h-12 text-base" />
          </Field>
          <Alert>{error}</Alert>
          <Button className="min-h-12 text-base" disabled={busy}>
            {busy ? 'Entrando…' : 'Entrar'}
          </Button>
          <p className="text-sm text-zinc-600">Esqueceu a senha? Peça uma nova ao gerente.</p>
        </form>
      )}
      <InstallAppButton appName={WAITER_APP_NAME} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 text-sm font-medium text-zinc-800" />
    </main>
  );
}

/** Mesas da loja e a mesa aberta. O que está na tela fica no endereço: o botão voltar do celular funciona. */
function Floor() {
  const { branding } = useBrand();
  const router = useRouter();
  const params = useSearchParams();
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [orders, setOrders] = useState<BoardOrder[] | null>(null);
  const [waiters, setWaiters] = useState<Waiter[] | null>(null);
  const [who, setWho] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [changing, setChanging] = useState(false);
  const [mine, setMine] = useState(false);
  const canScan = useCanScan();
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((list) => {
        const active = list.filter((s) => s.isActive);
        const saved = localStorage.getItem(STORE_KEY);
        setStores(active);
        setStoreId(active.find((s) => s.id === saved)?.id ?? active[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  const store = stores?.find((s) => s.id === storeId);
  const usesWaiters = !!store?.useWaiters;

  useEffect(() => {
    if (!storeId || !usesWaiters) return;
    let alive = true;
    api<Waiter[]>(`/stores/${storeId}/waiters`)
      .then((list) => {
        if (!alive) return;
        const saved = localStorage.getItem(`${WHO_KEY}.${storeId}`);
        const me = list.find((w) => w.isMe)?.id ?? list.find((w) => w.id === saved)?.id ?? '';
        setWaiters(list);
        setWho(me);
        // sem saber quem é, a taxa de serviço ficaria sem dono
        if (!me && list.length && saved !== 'none') setAsking(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [storeId, usesWaiters]);

  const current = useRef('');
  const load = useCallback(async () => {
    const list = (await api<BoardOrder[]>(`/stores/${storeId}/orders/board`)).filter(isOpen);
    if (current.current === storeId) {
      setOrders(list);
      setError('');
    }
    return list;
  }, [storeId]);

  // ao vivo: o que o caixa ou outro garçom lança aparece aqui
  useEffect(() => {
    if (!storeId) return;
    current.current = storeId;
    const refresh = () => load().catch((e) => current.current === storeId && setError(e.message));
    void refresh();
    let wait: ReturnType<typeof setTimeout> | undefined;
    const stop = subscribeOrders(storeId, {
      onStatus: (ok) => {
        setConnected(ok);
        if (ok) void refresh();
      },
      onEvent: () => {
        clearTimeout(wait);
        wait = setTimeout(refresh, 250);
      },
    });
    const clock = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearTimeout(wait);
      clearInterval(clock);
      stop();
    };
  }, [storeId, load]);

  if (!stores) return <main className="m-auto p-6">{error ? <Alert>{error}</Alert> : <p className="text-zinc-600">Carregando…</p>}</main>;
  if (!store) return <main className="m-auto p-6 text-zinc-700">Nenhuma loja liberada para o seu acesso. Fale com o gerente.</main>;

  const table = params.get('mesa');
  const orderId = params.get('pedido');
  const waiter = waiters?.find((w) => w.id === who);
  if (table || orderId) {
    return (
      <WaiterOrder
        key={`${storeId}.${table ?? orderId}`}
        store={store}
        table={table}
        orderId={orderId}
        orders={orders}
        waiterId={waiter?.id}
        connected={connected}
        reload={load}
      />
    );
  }

  const open = orders ?? [];
  const at = new Map<string, BoardOrder[]>();
  for (const o of open) if (o.tableLabel) at.set(cleanTab(o.tableLabel), [...(at.get(cleanTab(o.tableLabel)) ?? []), o]);
  const numbered = Array.from({ length: store.tableCount ?? 0 }, (_, i) => String(i + 1));
  const others = [...at.keys()].filter((l) => !numbered.includes(l)).sort(collator.compare);
  const unlabeled = open.filter((o) => !o.tableLabel);
  const isMine = (list: BoardOrder[]) => !!who && list.some((o) => o.waiterId === who);
  const onlyMine = mine && !!waiter;
  const show = (l: string) => !onlyMine || isMine(at.get(l) ?? []);
  const goTable = (label: string) => router.push(`${WAITER_APP_PATH}?mesa=${encodeURIComponent(label)}${at.has(label) ? '&n=1' : '&ver=cardapio&n=1'}`);
  /** número digitado, código de barras ou QR da comanda: abre a conta; devolve o problema, se não der */
  const openCode = (text: string): string | null => {
    const id = /\/pedido\/([0-9a-f-]{36})/i.exec(text)?.[1].toLowerCase();
    if (id || accountNumber(text)) {
      const found = id ? open.find((o) => o.id === id) : openTabs(open, text)[0];
      if (!found) return id ? 'Esta comanda já foi encerrada ou é de outra loja.' : `${tabName(text)}: conta encerrada ou de outra loja.`;
      router.push(`${WAITER_APP_PATH}?pedido=${found.id}&n=1`);
      return null;
    }
    const label = cleanTab(text);
    if (!label || label.length > 20) return 'Este código não é de uma comanda.';
    goTable(label);
    return null;
  };
  const myCount = [...at.values()].filter(isMine).length;

  return (
    <>
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-zinc-200 bg-white px-4 py-2.5">
        {branding?.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-contain ring-1 ring-zinc-200" />
        )}
        <span className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold leading-tight">Mesas</h1>
          <span className="block truncate text-sm text-zinc-600">{[stores.length > 1 ? store.name : branding?.displayName, waiter?.name].filter(Boolean).join(' · ')}</span>
        </span>
        <button type="button" onClick={() => setMenuOpen(true)} aria-label="Menu" className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-300">
          <MenuIcon aria-hidden className="h-5 w-5" />
        </button>
      </header>
      {!connected && !error && <p role="status" className="bg-amber-100 px-4 py-2 text-sm text-amber-950">Sem conexão. Tentando de novo…</p>}

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 p-4">
        <Alert>{error}</Alert>
        <OpenByNumber onOpen={openCode} onScan={canScan && orders ? () => setScanning(true) : undefined} />
        {waiter && (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-200 p-1">
            {[false, true].map((v) => (
              <button key={String(v)} type="button" aria-pressed={mine === v} onClick={() => setMine(v)} className={`min-h-10 rounded-lg text-sm font-medium ${mine === v ? 'bg-white shadow-sm' : 'text-zinc-700'}`}>
                {v ? `Minhas (${myCount})` : 'Todas'}
              </button>
            ))}
          </div>
        )}
        {!orders && !error && <p className="text-zinc-600">Carregando…</p>}
        {orders && numbered.some(show) && <Grid labels={numbered.filter(show)} at={at} now={now} onPick={goTable} />}
        {others.some(show) && (
          <section className="flex flex-col gap-2">
            <h2 className="font-semibold">{numbered.length ? 'Comandas e outras mesas' : 'Mesas e comandas abertas'}</h2>
            <Grid labels={others.filter(show)} at={at} now={now} onPick={goTable} />
          </section>
        )}
        {unlabeled.length > 0 && !onlyMine && (
          <section className="flex flex-col gap-2">
            <h2 className="font-semibold">Sem número</h2>
            <div className={GRID}>
              {unlabeled.map((o) => (
                <Tile key={o.id} title={o.customerName} small list={[o]} now={now} onClick={() => router.push(`${WAITER_APP_PATH}?pedido=${o.id}&n=1`)} />
              ))}
            </div>
          </section>
        )}
        {orders && onlyMine && !myCount && <p className="py-8 text-center text-zinc-600">Você ainda não tem mesa aberta.</p>}
        {orders && !onlyMine && !numbered.length && !open.length && <p className="py-8 text-center text-zinc-600">Nenhuma mesa aberta. Digite o número acima para começar.</p>}
      </main>

      {scanning && <ScanTabModal onRead={openCode} onClose={() => setScanning(false)} />}
      {menuOpen && (
        <Modal title="Menu" onClose={() => setMenuOpen(false)}>
          <div className="flex flex-col gap-2">
            {stores.length > 1 &&
              stores.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={s.id === storeId}
                  onClick={() => {
                    localStorage.setItem(STORE_KEY, s.id);
                    setOrders(null);
                    setWaiters(null);
                    setWho('');
                    setMine(false);
                    setStoreId(s.id);
                    setMenuOpen(false);
                  }}
                  className={`${ROW} ${s.id === storeId ? 'border-brand ring-1 ring-brand' : ''}`}
                >
                  <StoreIcon aria-hidden className="h-5 w-5" /> {s.name}
                </button>
              ))}
            {usesWaiters && !!waiters?.length && !waiter?.isMe && (
              <button
                type="button"
                className={ROW}
                onClick={() => {
                  setMenuOpen(false);
                  setAsking(true);
                }}
              >
                <UserRound aria-hidden className="h-5 w-5" /> {waiter ? `Garçom: ${waiter.name} (trocar)` : 'Escolher o garçom'}
              </button>
            )}
            <InstallAppButton appName={WAITER_APP_NAME} className={ROW} />
            <button
              type="button"
              className={ROW}
              onClick={() => {
                setMenuOpen(false);
                setChanging(true);
              }}
            >
              <KeyRound aria-hidden className="h-5 w-5" /> Alterar senha
            </button>
            <button type="button" className={ROW} onClick={signOut}>
              <LogOut aria-hidden className="h-5 w-5" /> Sair
            </button>
          </div>
        </Modal>
      )}
      {asking && waiters && (
        <Modal title="Quem está atendendo?" onClose={() => setAsking(false)}>
          <p className="mb-3 text-zinc-700">A mesa e a taxa de serviço ficam no nome de quem você escolher.</p>
          <div className="flex flex-col gap-2">
            {[...waiters, null].map((w) => (
              <button
                key={w?.id ?? 'none'}
                type="button"
                className={ROW}
                onClick={() => {
                  localStorage.setItem(`${WHO_KEY}.${storeId}`, w?.id ?? 'none');
                  setWho(w?.id ?? '');
                  setAsking(false);
                }}
              >
                {w?.name ?? 'Não estou na lista'}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {changing && <ChangePasswordModal onClose={() => setChanging(false)} />}
    </>
  );
}

const ROW = 'flex min-h-12 w-full items-center gap-3 rounded-xl border border-zinc-300 bg-white px-4 text-left font-medium text-zinc-900';
const GRID = 'grid grid-cols-3 gap-2.5 sm:grid-cols-5';

/** Mesa fora da grade ou comanda: digita (ou lê o código) e abre. */
function OpenByNumber({ onOpen, onScan }: { onOpen: (code: string) => string | null; onScan?: () => void }) {
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState('');
  const label = cleanTab(value);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (label) setProblem(onOpen(label) ?? '');
      }}
      className="flex flex-col gap-2"
    >
      <div className="flex gap-2">
      <Input aria-label="Número da mesa ou comanda" inputMode="numeric" maxLength={20} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Nº da mesa ou comanda" className="min-h-12 min-w-0 flex-1 text-base" />
      <Button className="min-h-12 px-5" disabled={!label}>
        Abrir
      </Button>
      {onScan && <ScanButton onClick={onScan} />}
      </div>
      <Alert>{problem}</Alert>
    </form>
  );
}

function Grid({ labels, at, now, onPick }: { labels: string[]; at: Map<string, BoardOrder[]>; now: number; onPick: (l: string) => void }) {
  return (
    <div className={GRID}>
      {labels.map((l) => (
        <Tile key={l} title={l} list={at.get(l) ?? []} now={now} onClick={() => onPick(l)} />
      ))}
    </div>
  );
}

function Tile({ title, small, list, now, onClick }: { title: string; small?: boolean; list: BoardOrder[]; now: number; onClick: () => void }) {
  const box = 'flex min-h-24 min-w-0 flex-col rounded-2xl border p-2.5 text-left';
  const name = <span className={`min-w-0 break-words font-semibold ${small ? 'line-clamp-2 text-sm' : 'text-2xl leading-none'}`}>{title}</span>;
  if (!list.length)
    return (
      <button type="button" onClick={onClick} aria-label={`Mesa ${title}, livre`} className={`${box} border-dashed border-zinc-400 bg-white`}>
        {name}
        <span className="mt-auto text-sm text-zinc-600">Livre</span>
      </button>
    );
  const paid = list.every(settled);
  const asked = list.some(billAsked);
  const m = Math.max(...list.map((o) => minutesSince(o.placedAt, now)));
  return (
    <button type="button" onClick={onClick} className={`${box} ${paid ? 'border-emerald-400 bg-emerald-50' : 'border-amber-400 bg-amber-50'}`}>
      {name}
      <span className="mt-1 text-xs text-zinc-700">
        {m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`}
        {list.length > 1 && ` · ${list.length} pedidos`}
      </span>
      {asked && <span className="mt-1 w-fit rounded bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Conta pedida</span>}
      <span className="mt-auto text-sm font-semibold">{list.every(isEmptyTable) ? 'Sem itens' : paid ? 'Pago' : formatBRL(list.reduce((n, o) => n + owed(o), 0))}</span>
    </button>
  );
}
