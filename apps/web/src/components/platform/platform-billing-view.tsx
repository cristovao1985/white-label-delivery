'use client';

import { useCallback, useEffect, useState } from 'react';
import { PayerModal } from '@/components/billing/payer-form';
import { Alert, Badge, Button, Field, Input, Modal, Switch } from '@/components/ui';
import { invoiceStatus, showDate, type Invoice, type Payer, type PaymentLink } from '@/lib/billing';
import { parseMoney } from '@/lib/menu-sheet';
import { matches, platformApi } from '@/lib/platform';
import { brl } from '@/lib/reseller';

type PlatformInvoice = Invoice & { tenantId: string; tenantName: string; note: string | null };
interface Client {
  id: string;
  name: string;
  isActive: boolean;
  totalCents: number;
  enabled: boolean;
  nextDueDate: string | null;
  payerReady: boolean;
}
interface Overview {
  today: string;
  gateway: { configured: boolean; livemode: boolean; webhook: boolean };
  invoices: PlatformInvoice[];
  clients: Client[];
}

const late = (i: Invoice, today: string) => i.status === 'open' && i.dueDate < today;
const FILTERS: { id: string; label: string; test: (i: PlatformInvoice, today: string) => boolean }[] = [
  { id: 'open', label: 'Em aberto', test: (i) => i.status === 'open' },
  { id: 'late', label: 'Atrasadas', test: late },
  { id: 'paid', label: 'Pagas', test: (i) => i.status === 'paid' },
  { id: 'cancelled', label: 'Canceladas', test: (i) => i.status === 'cancelled' },
];
const CHIP = 'rounded-full px-3 py-1.5 text-sm';
const chip = (on: boolean) => `${CHIP} ${on ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-100'}`;
const EMPTY = 'rounded-xl bg-white p-8 text-center text-zinc-500 ring-1 ring-zinc-200';

/** Dia 10 deste mês ou, se já passou, do próximo. */
function defaultDue(today: string) {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, d <= 10 ? m - 1 : m, 10)).toISOString().slice(0, 10);
}

export function PlatformBillingView() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'invoices' | 'clients'>('invoices');
  const [filter, setFilter] = useState('open');
  const [q, setQ] = useState('');
  const [link, setLink] = useState<{ invoice: PlatformInvoice; url: string } | null>(null);
  const [marking, setMarking] = useState<PlatformInvoice | null>(null);
  const [creating, setCreating] = useState<Client | null>(null);
  const [enabling, setEnabling] = useState<Client | null>(null);
  const [payer, setPayer] = useState<{ client: Client; payer: Payer } | null>(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(() => platformApi<Overview>('/platform/billing').then(setData), []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  /** Faz e recarrega; o erro aparece no alto da tela. */
  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy('');
    }
  }

  const openLink = (i: PlatformInvoice) =>
    run(i.id, async () => {
      const r = await platformApi<PaymentLink>(`/platform/billing/invoices/${i.id}/link`, { method: 'POST' });
      if ('url' in r) setLink({ invoice: i, url: r.url });
    });
  const editPayer = (client: Client) => run(client.id, async () => setPayer({ client, payer: (await platformApi<{ payer: Payer }>(`/platform/billing/tenants/${client.id}/payer`)).payer }));

  if (!data) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando…</p>;

  const { today, gateway } = data;
  const sum = (list: PlatformInvoice[]) => list.reduce((n, i) => n + i.amountCents, 0);
  const open = data.invoices.filter((i) => i.status === 'open');
  const month = today.slice(0, 7);
  // pagamento de teste não é dinheiro recebido
  const received = data.invoices.filter((i) => i.status === 'paid' && i.chargeStatus !== 'refunded' && (i.paidWith === 'manual' || i.livemode) && new Date(i.paidAt!).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).startsWith(month));
  const totals = [
    { label: 'Em aberto', list: open },
    { label: 'Atrasado', list: open.filter((i) => late(i, today)) },
    { label: 'Recebido neste mês', list: received },
  ];
  const found = data.invoices.filter((i) => matches(q, [i.tenantName, i.description, String(i.number)]));
  const invoices = found.filter((i) => FILTERS.find((f) => f.id === filter)!.test(i, today));
  // a próxima a vencer primeiro; nas outras, a mais recente
  if (filter === 'open' || filter === 'late') invoices.reverse();
  const clients = data.clients.filter((c) => matches(q, [c.name]) && (c.isActive || c.enabled));

  return (
    <div className="flex flex-col gap-4">
      {error && <Alert>{error}</Alert>}
      {!gateway.configured ? (
        <Alert kind="info">O Calebe Pay ainda não está ligado: dá para gerar faturas e marcar como pagas, mas não o link de Pix e boleto. Falta a chave CALEBEPAY_API_KEY na configuração da API.</Alert>
      ) : !gateway.livemode ? (
        <Alert kind="info">Modo de teste do Calebe Pay: os links abrem, mas nenhum pagamento é de verdade.</Alert>
      ) : (
        !gateway.webhook && <Alert kind="info">Falta o segredo dos avisos (CALEBEPAY_WEBHOOK_SECRET): a baixa sai em até 10 minutos, em vez de na hora.</Alert>
      )}

      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
        {totals.map((t) => (
          <div key={t.label} className="grid grid-cols-[1fr_auto] items-center gap-x-4 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-zinc-200 sm:block sm:p-4">
            <dt className="text-sm text-zinc-600">{t.label}</dt>
            <dd className="row-span-2 text-xl font-semibold tabular-nums sm:mt-1 sm:text-2xl">{brl(sum(t.list))}</dd>
            <dd className="text-xs text-zinc-500">{t.list.length === 1 ? '1 fatura' : `${t.list.length} faturas`}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-full bg-white p-1 ring-1 ring-zinc-200">
          {(['invoices', 'clients'] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} aria-pressed={view === v} className={`rounded-full px-3 py-1 text-sm ${view === v ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}>
              {v === 'invoices' ? 'Faturas' : 'Clientes'}
            </button>
          ))}
        </div>
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar cliente" aria-label="Buscar cliente" className="min-w-40 flex-1 bg-white" />
      </div>

      {view === 'invoices' ? (
        <>
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button key={f.id} onClick={() => setFilter(f.id)} aria-pressed={filter === f.id} className={chip(filter === f.id)}>
                {f.label} <span className="ml-1 opacity-70">{found.filter((i) => f.test(i, today)).length}</span>
              </button>
            ))}
          </div>
          {invoices.length === 0 && <p className={EMPTY}>{data.invoices.length ? 'Nenhuma fatura aqui.' : 'Nenhuma fatura ainda. Em Clientes, ligue a cobrança de quem vai pagar por aqui.'}</p>}
          <ul className="flex flex-col gap-2">
            {invoices.map((i) => {
              const s = invoiceStatus(i, today);
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-white p-4 text-sm shadow-sm ring-1 ring-zinc-200">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="font-medium">{i.tenantName}</p>
                    <p className="text-zinc-600">
                      {i.description} · nº {i.number}
                    </p>
                    {i.note && <p className="text-xs text-amber-800">{i.note}</p>}
                  </div>
                  <div className="basis-28">
                    <p className="font-semibold tabular-nums">{brl(i.amountCents)}</p>
                    <p className="text-xs text-zinc-500">Vence {showDate(i.dueDate)}</p>
                  </div>
                  <div className="basis-36 text-xs text-zinc-500">
                    <span className="flex flex-wrap gap-1">
                      <Badge tone={s.tone}>{s.label}</Badge>
                      {i.livemode === false && i.paidWith !== 'manual' && <Badge>Teste</Badge>}
                    </span>
                    {s.detail && <span className="mt-0.5 block">{s.detail}</span>}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {i.status === 'open' && (
                      <>
                        {gateway.configured && (
                          <Button variant="ghost" className="py-1 text-xs" disabled={!!busy} onClick={() => openLink(i)}>
                            {busy === i.id ? 'Abrindo…' : 'Link de pagamento'}
                          </Button>
                        )}
                        <Button variant="ghost" className="py-1 text-xs" disabled={!!busy} onClick={() => setMarking(i)}>
                          Marcar como paga
                        </Button>
                        <Button
                          variant="danger"
                          className="py-1 text-xs"
                          disabled={!!busy}
                          onClick={() =>
                            confirm(`Cancelar a fatura nº ${i.number} de ${i.tenantName}?${i.chargeStatus === 'pending' ? '\n\nJá existe um Pix ou boleto gerado, que ainda pode ser pago. Cancele também no painel do Calebe Pay.' : ''}`) &&
                            run(i.id, () => platformApi(`/platform/billing/invoices/${i.id}/cancel`, { method: 'POST' }))
                          }
                        >
                          Cancelar
                        </Button>
                      </>
                    )}
                    {i.status === 'paid' && i.paidWith === 'manual' && (
                      <Button variant="ghost" className="py-1 text-xs" disabled={!!busy} onClick={() => confirm(`Voltar a fatura nº ${i.number} para em aberto?`) && run(i.id, () => platformApi(`/platform/billing/invoices/${i.id}/reopen`, { method: 'POST' }))}>
                        Desfazer pagamento
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          <p className="text-sm text-zinc-600">Só paga por aqui quem estiver ligado. A fatura aparece no painel do cliente 5 dias antes de vencer. Clientes de revenda ficam de fora por enquanto.</p>
          {clients.length === 0 && <p className={EMPTY}>Nenhum cliente encontrado.</p>}
          <ul className="flex flex-col gap-2">
            {clients.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-white p-4 text-sm shadow-sm ring-1 ring-zinc-200">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium">{c.name}</p>
                  <p className="text-xs text-zinc-500">{c.payerReady ? 'Dados de cobrança completos' : 'Faltam dados de cobrança (o cliente também pode preencher)'}</p>
                </div>
                <div className="basis-40">
                  <p className="font-semibold tabular-nums">{brl(c.totalCents)}</p>
                  <p className="text-xs text-zinc-500">{c.nextDueDate ? `Próxima: ${showDate(c.nextDueDate)}` : 'por mês'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {c.enabled && (
                    <Button variant="ghost" className="py-1 text-xs" disabled={!!busy} onClick={() => setEnabling(c)}>
                      Vencimento
                    </Button>
                  )}
                  <Button variant="ghost" className="py-1 text-xs" disabled={!!busy} onClick={() => editPayer(c)}>
                    Dados
                  </Button>
                  <Button variant="ghost" className="py-1 text-xs" disabled={!!busy} onClick={() => setCreating(c)}>
                    Fatura avulsa
                  </Button>
                  <span className="ml-2 inline-flex">
                    <Switch
                      label={`Cobrar a mensalidade de ${c.name}`}
                      checked={c.enabled}
                      onChange={(v) =>
                        v
                          ? setEnabling(c)
                          : confirm(`Parar de cobrar ${c.name}? As faturas já geradas continuam em aberto.`) && run(c.id, () => platformApi(`/platform/billing/tenants/${c.id}`, { method: 'PUT', json: { enabled: false } }))
                      }
                    />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {link && <LinkModal {...link} onClose={() => setLink(null)} />}
      {marking && (
        <MarkPaidModal
          invoice={marking}
          today={today}
          onClose={() => setMarking(null)}
          onDone={() => {
            setMarking(null);
            void run('', async () => undefined);
          }}
        />
      )}
      {enabling && (
        <DueModal
          client={enabling}
          today={today}
          onClose={() => setEnabling(null)}
          onDone={() => {
            setEnabling(null);
            void run('', async () => undefined);
          }}
        />
      )}
      {creating && (
        <NewInvoiceModal
          client={creating}
          today={today}
          onClose={() => setCreating(null)}
          onDone={() => {
            setCreating(null);
            setView('invoices');
            setFilter('open');
            void run('', async () => undefined);
          }}
        />
      )}
      {payer && (
        <PayerModal
          title={`Dados de cobrança · ${payer.client.name}`}
          payer={payer.payer}
          onClose={() => setPayer(null)}
          onSave={async (p) => {
            await platformApi(`/platform/billing/tenants/${payer.client.id}/payer`, { method: 'PUT', json: p });
            setPayer(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

function LinkModal({ invoice: i, url, onClose }: { invoice: PlatformInvoice; url: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const message = `Olá! Segue o link para pagar a ${i.description.replace(/^M/, 'm')} da Oxe Delivery (${i.tenantName}): ${brl(i.amountCents)}, vencimento ${showDate(i.dueDate)}.\n\n${url}`;
  return (
    <Modal title="Link de pagamento" onClose={onClose} footer={<Button onClick={onClose}>Concluir</Button>}>
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-zinc-600">O cliente abre, escolhe Pix ou boleto e paga. O mesmo link aparece no painel dele, em Mensalidade.</p>
        <pre className="whitespace-pre-wrap break-words rounded-lg bg-zinc-50 p-3 font-mono text-xs ring-1 ring-zinc-200">{message}</pre>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => navigator.clipboard.writeText(message).then(() => setCopied(true))}>
            {copied ? 'Copiado!' : 'Copiar mensagem'}
          </Button>
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-50">
            Abrir link
          </a>
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700">
            Enviar no WhatsApp
          </a>
        </div>
      </div>
    </Modal>
  );
}

/** Janela com um formulário curto: cuida do envio e do erro. */
function FormModal({ title, submit, onClose, onSubmit, children }: { title: string; submit: string; onClose: () => void; onSubmit: () => Promise<void>; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" type="button" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" form="billing-form" disabled={busy}>
            {busy ? 'Salvando…' : submit}
          </Button>
        </>
      }
    >
      <form
        id="billing-form"
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await onSubmit();
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
      >
        {children}
        {error && <Alert>{error}</Alert>}
      </form>
    </Modal>
  );
}

function MarkPaidModal({ invoice: i, today, onClose, onDone }: { invoice: PlatformInvoice; today: string; onClose: () => void; onDone: () => void }) {
  const [paidOn, setPaidOn] = useState(today);
  const [note, setNote] = useState('');
  return (
    <FormModal
      title={`Marcar como paga · ${i.tenantName}`}
      submit="Marcar como paga"
      onClose={onClose}
      onSubmit={async () => {
        await platformApi(`/platform/billing/invoices/${i.id}/mark-paid`, { method: 'POST', json: { paidOn, note } });
        onDone();
      }}
    >
      <p className="text-sm text-zinc-600">
        Para quem pagou por fora (Pix direto, dinheiro). {i.description}: {brl(i.amountCents)}.
        {i.chargeStatus === 'pending' && ' Já existe um Pix ou boleto gerado: cancele no painel do Calebe Pay para não ser pago de novo.'}
      </p>
      <Field label="Pago em">
        <Input type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} required />
      </Field>
      <Field label="Anotação" hint="Opcional. Só você vê.">
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="ex.: Pix na conta da empresa" />
      </Field>
    </FormModal>
  );
}

function DueModal({ client: c, today, onClose, onDone }: { client: Client; today: string; onClose: () => void; onDone: () => void }) {
  const [due, setDue] = useState(c.nextDueDate ?? defaultDue(today));
  return (
    <FormModal
      title={c.enabled ? `Vencimento · ${c.name}` : `Cobrar mensalidade · ${c.name}`}
      submit={c.enabled ? 'Salvar' : 'Ligar cobrança'}
      onClose={onClose}
      onSubmit={async () => {
        await platformApi(`/platform/billing/tenants/${c.id}`, { method: 'PUT', json: { enabled: true, nextDueDate: due } });
        onDone();
      }}
    >
      <p className="text-sm text-zinc-600">
        {brl(c.totalCents)} por mês, o valor que está no cadastro do cliente. Para dar um tempo grátis, escolha uma data mais à frente.
      </p>
      <Field label={c.enabled ? 'Vencimento da próxima fatura' : 'Vencimento da primeira fatura'} hint={due ? `Depois, todo dia ${Number(due.slice(8))}. A fatura aparece 5 dias antes; se faltar menos que isso, aparece agora.` : undefined}>
        <Input type="date" value={due} min={today} onChange={(e) => setDue(e.target.value)} required />
      </Field>
    </FormModal>
  );
}

function NewInvoiceModal({ client: c, today, onClose, onDone }: { client: Client; today: string; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ description: '', amount: '', dueDate: today });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <FormModal
      title={`Fatura avulsa · ${c.name}`}
      submit="Criar fatura"
      onClose={onClose}
      onSubmit={async () => {
        const amountCents = parseMoney(form.amount);
        if (!amountCents) throw new Error('Valor inválido. Exemplo: 149,90');
        await platformApi(`/platform/billing/tenants/${c.id}/invoices`, { method: 'POST', json: { description: form.description, amountCents, dueDate: form.dueDate } });
        onDone();
      }}
    >
      <Field label="Do que é" hint="O cliente vê este texto na fatura.">
        <Input value={form.description} onChange={set('description')} required maxLength={120} placeholder="ex.: Instalação do sistema" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Valor (R$)">
          <Input value={form.amount} onChange={set('amount')} required inputMode="decimal" placeholder="149,90" />
        </Field>
        <Field label="Vencimento">
          <Input type="date" value={form.dueDate} min={today} onChange={set('dueDate')} required />
        </Field>
      </div>
    </FormModal>
  );
}
