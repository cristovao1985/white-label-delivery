'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, LogOut, Plus, Store as StoreIcon } from 'lucide-react';
import { InstallAppButton, PwaSetup } from '@/components/install-app';
import { Alert, Button, Field, Input } from '@/components/ui';
import { formatBRL } from '@/lib/api';
import {
  COURIER_APP_NAME,
  cleanCode,
  courierAppApi,
  courierAuth,
  type CourierMe,
  type CourierStore,
  type Statement,
} from '@/lib/courier-app';
import { WorkPanel } from './work';
import { VehicleCard, VehicleFields, emptyVehicle, vehiclePayload, vehicleProblem, type VehicleForm } from './vehicle';

/** (87) 99999-0000 enquanto digita */
function maskPhone(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

const pinInput = (v: string) => v.replace(/\D/g, '').slice(0, 6);

/** Tela do app: login (sem conta) ou lojas e extrato. */
export function CourierApp() {
  const params = useSearchParams();
  const router = useRouter();
  const urlCode = cleanCode(params.get('codigo') ?? '');
  // o token fica no aparelho: lido depois de montar (servidor e navegador começam iguais)
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => queueMicrotask(() => setToken(courierAuth.token)), []);

  const clearUrlCode = useCallback(() => router.replace('/entregador'), [router]);

  return (
    // app do entregador: preto e branco (botões pretos, sem a cor de uma loja)
    <div className="min-h-dvh bg-zinc-50 text-zinc-900" style={{ ['--brand-primary' as string]: '#111111', ['--brand-contrast' as string]: '#ffffff' }}>
      <PwaSetup />
      <title>{COURIER_APP_NAME}</title>
      {token === undefined ? null : token ? (
        <Home
          pendingCode={urlCode}
          onCodeUsed={clearUrlCode}
          onLogout={() => {
            courierAuth.clear();
            setToken(null);
          }}
        />
      ) : (
        <AuthScreen
          code={urlCode}
          onDone={(t, usedCode) => {
            courierAuth.set(t);
            if (usedCode) clearUrlCode();
            setToken(t);
          }}
        />
      )}
    </div>
  );
}

function Header({ children }: { children?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-3">
      <span className="text-lg font-black italic tracking-tight">{COURIER_APP_NAME}</span>
      {children}
    </header>
  );
}

// ------------------------------------------------------------------ login

type Mode = 'login' | 'signup' | 'reset';

function AuthScreen({ code, onDone }: { code: string; onDone: (token: string, usedCode: boolean) => void }) {
  // chegou pelo QR da loja: começa no primeiro acesso
  const [mode, setMode] = useState<Mode>(code ? 'signup' : 'login');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [name, setName] = useState('');
  const [storeCode, setStoreCode] = useState(code);
  const [resetCode, setResetCode] = useState('');
  const [vehicle, setVehicle] = useState<VehicleForm>(emptyVehicle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = mode === 'signup' ? vehicleProblem(vehicle) : null;
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    try {
      const path = mode === 'signup' ? '/signup' : mode === 'reset' ? '/reset-pin' : '/login';
      const json =
        mode === 'signup'
          ? { phone, pin, name, code: storeCode, ...vehiclePayload(vehicle) }
          : mode === 'reset'
            ? { phone, pin, resetCode }
            : { phone, pin };
      const { accessToken } = await courierAppApi<{ accessToken: string }>(path, { method: 'POST', json });
      // já tinha conta e veio pelo QR de outra loja: o código fica para a tela inicial pedir o acesso
      onDone(accessToken, mode === 'signup');
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const titles: Record<Mode, string> = { login: 'Entrar', signup: 'Primeiro acesso', reset: 'Criar PIN novo' };

  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-md flex-col gap-5 px-4 py-6">
        <div>
          <h1 className="text-2xl font-bold">{titles[mode]}</h1>
          <p className="mt-1 text-sm text-zinc-600">
            {mode === 'signup'
              ? 'Crie sua conta com o código ou o QR da loja. Depois que a loja aprovar, você vê suas entregas e quanto tem a receber.'
              : mode === 'reset'
                ? 'Peça para a loja um código de troca de PIN (em Entregadores) e crie um PIN novo.'
                : 'Suas entregas e quanto você tem a receber de cada loja, num lugar só.'}
          </p>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-4">
          {mode === 'signup' && (
            <Field label="Seu nome">
              <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2} maxLength={80} />
            </Field>
          )}
          <Field label="WhatsApp">
            <Input value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} inputMode="tel" autoComplete="tel" placeholder="(87) 99999-0000" required />
          </Field>
          {mode === 'signup' && (
            <Field label="Código da loja" hint="6 letras e números, como K7M2QX. Ou aponte a câmera para o QR da loja.">
              <Input
                value={storeCode}
                onChange={(e) => setStoreCode(cleanCode(e.target.value))}
                className="font-mono text-lg uppercase tracking-[0.3em]"
                autoCapitalize="characters"
                autoComplete="off"
                required
                minLength={6}
              />
            </Field>
          )}
          {mode === 'reset' && (
            <Field label="Código de troca (da loja)">
              <Input
                value={resetCode}
                onChange={(e) => setResetCode(cleanCode(e.target.value))}
                className="font-mono text-lg uppercase tracking-[0.3em]"
                autoCapitalize="characters"
                autoComplete="off"
                required
                minLength={6}
              />
            </Field>
          )}
          <Field label={mode === 'login' ? 'PIN' : 'Crie um PIN de 6 números'} hint={mode === 'login' ? undefined : 'Evite 123456, 111111 e a sua data de nascimento.'}>
            <Input
              value={pin}
              onChange={(e) => setPin(pinInput(e.target.value))}
              type="password"
              inputMode="numeric"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              className="font-mono text-lg tracking-[0.4em]"
              required
              minLength={6}
            />
          </Field>
          {mode === 'signup' && <VehicleFields value={vehicle} onChange={setVehicle} />}
          <Alert>{error}</Alert>
          <Button type="submit" disabled={busy} className="py-3 text-base">
            {busy ? 'Aguarde…' : mode === 'signup' ? 'Criar conta' : mode === 'reset' ? 'Salvar PIN e entrar' : 'Entrar'}
          </Button>
        </form>

        <div className="flex flex-col gap-2 text-center text-sm">
          {mode !== 'login' && (
            <button className="font-medium underline" onClick={() => (setMode('login'), setError(''))}>
              Já tenho conta: entrar
            </button>
          )}
          {mode !== 'signup' && (
            <button className="font-medium underline" onClick={() => (setMode('signup'), setError(''))}>
              Primeiro acesso: tenho o código da loja
            </button>
          )}
          {mode === 'login' && (
            <button className="text-zinc-600 underline" onClick={() => (setMode('reset'), setError(''))}>
              Esqueci meu PIN
            </button>
          )}
        </div>
        <InstallAppButton appName={COURIER_APP_NAME} className="justify-center" />
      </main>
    </>
  );
}

// ------------------------------------------------------------------ início

function Home({ pendingCode, onCodeUsed, onLogout }: { pendingCode: string; onCodeUsed: () => void; onLogout: () => void }) {
  const [me, setMe] = useState<CourierMe | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<CourierStore | null>(null);
  const [adding, setAdding] = useState(false);
  const [info, setInfo] = useState('');

  const load = useCallback(
    () =>
      courierAppApi<CourierMe>('/me').then(setMe, (e) => {
        if ((e as { status?: number }).status === 401) onLogout();
        else setError((e as Error).message);
      }),
    [onLogout],
  );

  useEffect(() => {
    load();
  }, [load]);

  // abriu pelo QR de outra loja já logado: pede o acesso a ela
  useEffect(() => {
    if (!pendingCode) return;
    courierAppApi<{ name: string; status: string }>('/stores', { method: 'POST', json: { code: pendingCode } })
      .then((r) => setInfo(r.status === 'pending' ? `Pedido enviado para ${r.name}. Aguarde a loja aprovar.` : `${r.name} já está na sua lista.`))
      .catch((e) => setError((e as Error).message))
      .finally(() => {
        onCodeUsed();
        load();
      });
  }, [pendingCode, onCodeUsed, load]);

  if (open) return <StatementView store={open} onBack={() => (setOpen(null), load())} />;

  return (
    <>
      <Header>
        <button onClick={onLogout} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-zinc-600 hover:bg-zinc-100" aria-label="Sair">
          <LogOut aria-hidden className="h-4 w-4" />
          Sair
        </button>
      </Header>
      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-5">
        {!me ? (
          error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando…</p>
        ) : (
          <>
            <p className="text-zinc-600">
              Olá, <strong className="text-zinc-900">{me.account.name.split(' ')[0]}</strong>
            </p>
            <WorkPanel stores={me.stores} />

            <section className="rounded-2xl bg-zinc-900 p-4 text-white">
              <p className="text-sm text-white/70">A receber de todas as lojas</p>
              <p className="mt-1 text-3xl font-bold">{formatBRL(me.totalPendingCents)}</p>
              <p className="mt-1 text-xs text-white/60">Entregas concluídas e ainda não pagas, pela mesma conta que a loja usa no acerto.</p>
            </section>

            <Alert kind="success">{info}</Alert>
            <Alert>{error}</Alert>

            <VehicleCard key={me.account.vehicle?.updatedAt ?? 'sem'} vehicle={me.account.vehicle} onSaved={load} />

            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold text-zinc-500">Suas lojas</h2>
              {!me.stores.length && <p className="rounded-xl bg-white p-4 text-sm text-zinc-600 ring-1 ring-zinc-200">Nenhuma loja ainda. Adicione com o código da loja.</p>}
              {me.stores.map((s) => (
                <StoreRow key={s.tenantId} store={s} onOpen={() => setOpen(s)} />
              ))}
            </section>

            {adding ? (
              <AddStore
                onClose={() => setAdding(false)}
                onAdded={(msg) => {
                  setAdding(false);
                  setInfo(msg);
                  load();
                }}
              />
            ) : (
              <Button variant="ghost" onClick={() => (setAdding(true), setInfo(''))} className="justify-center ring-1 ring-zinc-300">
                <Plus aria-hidden className="h-4 w-4" />
                Adicionar loja
              </Button>
            )}
            <InstallAppButton appName={COURIER_APP_NAME} className="justify-center" />
          </>
        )}
      </main>
    </>
  );
}

function StoreRow({ store: s, onOpen }: { store: CourierStore; onOpen: () => void }) {
  const canOpen = s.status !== 'pending';
  const body = (
    <>
      {s.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={s.logoUrl} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover ring-1 ring-zinc-200" />
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-100">
          <StoreIcon aria-hidden className="h-5 w-5 text-zinc-500" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{s.name}</span>
        <span className="block text-sm text-zinc-500">
          {s.status === 'pending'
            ? 'Aguardando a loja aprovar'
            : s.pendingDeliveries
              ? `${s.pendingDeliveries} entrega(s) a receber`
              : 'Nada pendente'}
        </span>
        {s.status === 'revoked' && <span className="mt-1 inline-block rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">Acesso encerrado</span>}
      </span>
      {canOpen && (
        <span className="flex items-center gap-1 text-right">
          <span className="font-semibold">{formatBRL(s.pendingCents)}</span>
          <ChevronRight aria-hidden className="h-4 w-4 text-zinc-400" />
        </span>
      )}
    </>
  );
  return canOpen ? (
    <button onClick={onOpen} className="flex items-center gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-zinc-200 hover:ring-zinc-400">
      {body}
    </button>
  ) : (
    <div className="flex items-center gap-3 rounded-2xl bg-white p-3 opacity-80 ring-1 ring-zinc-200">{body}</div>
  );
}

function AddStore({ onClose, onAdded }: { onClose: () => void; onAdded: (msg: string) => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await courierAppApi<{ name: string; status: string }>('/stores', { method: 'POST', json: { code } });
      onAdded(r.status === 'pending' ? `Pedido enviado para ${r.name}. Aguarde a loja aprovar.` : `${r.name} já está na sua lista.`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
      <Field label="Código da loja" hint="Peça na loja (em Entregadores) ou aponte a câmera do celular para o QR dela.">
        <Input
          value={code}
          onChange={(e) => setCode(cleanCode(e.target.value))}
          className="font-mono text-lg uppercase tracking-[0.3em]"
          autoCapitalize="characters"
          autoComplete="off"
          autoFocus
          required
          minLength={6}
        />
      </Field>
      <Alert>{error}</Alert>
      <div className="flex gap-2">
        <Button type="button" variant="ghost" onClick={onClose} className="flex-1 justify-center">
          Cancelar
        </Button>
        <Button type="submit" disabled={busy || code.length < 6} className="flex-1 justify-center">
          {busy ? 'Enviando…' : 'Pedir acesso'}
        </Button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ extrato

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Períodos rápidos (semana começa na segunda). */
function periods() {
  const now = new Date();
  const day = (now.getDay() + 6) % 7; // segunda = 0
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day);
  const lastMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7);
  const lastSunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 1);
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const firstOfLast = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const endOfLast = new Date(now.getFullYear(), now.getMonth(), 0);
  return [
    { key: 'week', label: 'Esta semana', from: iso(monday), to: iso(now) },
    { key: 'lastweek', label: 'Semana passada', from: iso(lastMonday), to: iso(lastSunday) },
    { key: 'month', label: 'Este mês', from: iso(firstOfMonth), to: iso(now) },
    { key: 'lastmonth', label: 'Mês passado', from: iso(firstOfLast), to: iso(endOfLast) },
  ];
}

const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
const dateBR = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR');
const PAY_LABEL: Record<string, (v: number) => string> = {
  fixed_per_delivery: (v) => `${formatBRL(v)} por entrega`,
  percent_of_fee: (v) => `${String(v / 100).replace('.', ',')}% da taxa de entrega`,
  daily: (v) => `Diária de ${formatBRL(v)}`,
};

function StatementView({ store, onBack }: { store: CourierStore; onBack: () => void }) {
  const list = periods();
  const [period, setPeriod] = useState(list[0]);
  const [data, setData] = useState<Statement | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    courierAppApi<Statement>(`/stores/${store.tenantId}/statement?from=${period.from}&to=${period.to}`).then(
      (d) => (setData(d), setError('')),
      (e) => setError((e as Error).message),
    );
  }, [store.tenantId, period]);

  const days = data ? [...new Set(data.lines.map((l) => l.day))].sort().reverse() : [];

  return (
    <>
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-zinc-200 bg-white px-2 py-3">
        <button onClick={onBack} className="rounded-lg p-2 hover:bg-zinc-100" aria-label="Voltar">
          <ChevronLeft aria-hidden className="h-5 w-5" />
        </button>
        <span className="truncate text-lg font-bold">{store.name}</span>
      </header>
      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-5">
        {data?.status === 'revoked' && (
          <Alert kind="info">A loja encerrou seu acesso. Você continua vendo o histórico e o que falta receber até a loja pagar.</Alert>
        )}

        <section className="rounded-2xl bg-zinc-900 p-4 text-white">
          <p className="text-sm text-white/70">A receber desta loja (todo o período)</p>
          <p className="mt-1 text-3xl font-bold">{formatBRL(data?.pendingAllCents ?? store.pendingCents)}</p>
          {data?.payType && data.payValue != null && <p className="mt-1 text-xs text-white/60">Combinado: {PAY_LABEL[data.payType]?.(data.payValue)}</p>}
        </section>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {list.map((p) => (
            <button
              key={p.key}
              onClick={() => setPeriod(p)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${p.key === period.key ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-200'}`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <Alert>{error}</Alert>
        {!data ? (
          !error && <p className="text-zinc-500">Carregando…</p>
        ) : (
          <>
            <section className="grid grid-cols-3 gap-2 text-center">
              <Stat label="Entregas" value={String(data.period.deliveries)} />
              <Stat label="A receber" value={formatBRL(data.period.pending.totalCents)} />
              <Stat label="Já pagas" value={String(data.period.paidDeliveries)} />
            </section>
            {data.period.pending.dailyCents > 0 && (
              <p className="text-sm text-zinc-600">
                Inclui {data.period.pending.days.length} diária(s) a receber: {formatBRL(data.period.pending.dailyCents)}.
              </p>
            )}

            <section className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold text-zinc-500">Entregas no período</h2>
              {!days.length && <p className="rounded-xl bg-white p-4 text-sm text-zinc-600 ring-1 ring-zinc-200">Nenhuma entrega concluída neste período.</p>}
              {days.map((d) => {
                const lines = data.lines.filter((l) => l.day === d);
                return (
                  <div key={d} className="rounded-2xl bg-white ring-1 ring-zinc-200">
                    <div className="flex justify-between border-b border-zinc-100 px-3 py-2 text-sm">
                      <span className="font-semibold capitalize">{dayLabel(d)}</span>
                      <span className="text-zinc-500">
                        {lines.length} · {formatBRL(lines.reduce((n, l) => n + l.feeCents, 0))}
                      </span>
                    </div>
                    <ul className="divide-y divide-zinc-100">
                      {lines.map((l) => (
                        <li key={l.orderId} className="flex items-center gap-3 px-3 py-2 text-sm">
                          <span className="min-w-0 flex-1">
                            <span className="font-medium">Pedido #{l.number}</span>
                            <span className="block truncate text-xs text-zinc-500">
                              {new Date(l.deliveredAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                              {l.neighborhood ? ` · ${l.neighborhood}` : ''}
                              {l.storeName ? ` · ${l.storeName}` : ''}
                            </span>
                          </span>
                          <span className="text-right">
                            <span className="block font-medium">{formatBRL(l.feeCents)}</span>
                            <span className={`text-xs font-medium ${l.paid ? 'text-emerald-700' : 'text-amber-700'}`}>{l.paid ? 'pago' : 'a receber'}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </section>

            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold text-zinc-500">Pagamentos da loja</h2>
              {!data.payments.length && <p className="rounded-xl bg-white p-4 text-sm text-zinc-600 ring-1 ring-zinc-200">Nenhum pagamento neste período.</p>}
              {data.payments.map((p) => (
                <div key={p.id} className="rounded-2xl bg-white p-3 text-sm ring-1 ring-zinc-200">
                  <div className="flex justify-between">
                    <span className="font-semibold">{formatBRL(p.totalCents)}</span>
                    <span className="text-zinc-500">pago em {new Date(p.paidAt).toLocaleDateString('pt-BR')}</span>
                  </div>
                  <p className="mt-1 text-zinc-600">
                    {dateBR(p.periodStart)} a {dateBR(p.periodEnd)} · {p.deliveries} entrega(s)
                    {p.dailyCents ? ` · diárias ${formatBRL(p.dailyCents)}` : ''}
                    {p.adjustmentCents ? ` · ${p.adjustmentCents > 0 ? 'bônus' : 'desconto'} ${formatBRL(Math.abs(p.adjustmentCents))}` : ''}
                    {p.tabDiscountCents ? ` · fiado descontado ${formatBRL(p.tabDiscountCents)}` : ''}
                  </p>
                  {p.notes && <p className="mt-1 text-zinc-500">{p.notes}</p>}
                </div>
              ))}
            </section>
          </>
        )}
      </main>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white px-2 py-3 ring-1 ring-zinc-200">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-0.5 font-bold">{value}</p>
    </div>
  );
}
