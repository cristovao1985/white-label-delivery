'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card } from '@/components/ui';
import { api } from '@/lib/api';
import { BILLING_EVENT, invoiceStatus, showDate, type Invoice, type Payer, type PaymentLink } from '@/lib/billing';
import { brl } from '@/lib/reseller';
import { PayerModal } from './payer-form';

interface BillingData {
  today: string;
  canPay: boolean;
  invoices: Invoice[];
  account: { enabled: boolean; dueDay: number; nextDueDate: string | null } | null;
  ready: boolean;
  payer: Payer;
}

/** De quanto em quanto tempo conferir, e por quanto tempo, enquanto a página de pagamento está em outra aba. */
const WATCH_EVERY_MS = 12_000;
const WATCH_FOR_MS = 20 * 60_000;

/**
 * No computador, o pagamento abre em outra aba e o painel continua à vista; no celular e no tablet, na mesma tela.
 * Precisa rodar no próprio clique: depois de esperar a resposta da API, o navegador bloqueia a aba nova.
 */
function openPaymentTab(): Window | null {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return null;
  const tab = window.open('', '_blank');
  if (!tab) return null; // aba bloqueada: segue na mesma tela
  tab.opener = null;
  tab.document.title = 'Abrindo o pagamento…';
  tab.document.body.textContent = 'Abrindo a página de pagamento…';
  tab.document.body.style.cssText = 'font: 16px system-ui, sans-serif; padding: 32px; color: #3f3f46';
  return tab;
}

/** Mensalidade da plataforma, para o dono: pagar e ver o histórico. */
export function BillingView() {
  const [data, setData] = useState<BillingData | null>(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState('');
  /** fatura com a página de pagamento aberta em outra aba */
  const [watching, setWatching] = useState('');
  /** formulário aberto; com fatura, segue para o pagamento ao salvar */
  const [form, setForm] = useState<{ invoiceId?: string } | null>(null);

  const load = useCallback(
    () =>
      api<BillingData>('/billing').then((d) => {
        setData(d);
        setError('');
        window.dispatchEvent(new Event(BILLING_EVENT));
      }),
    [],
  );

  useEffect(() => {
    const refresh = () => void load().catch((e) => setError(e.message));
    refresh();
    // voltou da página de pagamento (inclusive pelo botão voltar): confere se já caiu
    const onShow = () => {
      setPaying('');
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('pageshow', onShow);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      window.removeEventListener('pageshow', onShow);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [load]);

  const waiting = !!watching && !!data?.invoices.some((i) => i.id === watching && i.status === 'open');
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void load().catch(() => {}), WATCH_EVERY_MS);
    const stop = setTimeout(() => setWatching(''), WATCH_FOR_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [waiting, load]);

  async function pay(id: string, tab: Window | null) {
    setPaying(id);
    setError('');
    try {
      const r = await api<PaymentLink>(`/billing/invoices/${id}/link`, { method: 'POST', notify: false, ownError: true });
      if ('url' in r) {
        if (!tab) return void window.location.assign(r.url);
        // fechou a aba antes de o link chegar: nada a abrir
        if (!tab.closed) {
          tab.location.href = r.url;
          setWatching(id);
          void load().catch(() => {}); // os dados de cobrança podem ter acabado de ser salvos
        }
      } else {
        tab?.close();
        await load();
      }
    } catch (e) {
      tab?.close();
      setError((e as Error).message);
    }
    setPaying('');
  }

  const open = data?.invoices.filter((i) => i.status === 'open').reverse() ?? [];
  const past = data?.invoices.filter((i) => i.status !== 'open') ?? [];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold">Mensalidade</h1>
        <p className="mt-1 text-sm text-zinc-600">O que você paga pelo uso do sistema. Pix cai na hora; boleto leva até 3 dias úteis para confirmar.</p>
      </header>
      {error && <Alert>{error}</Alert>}
      {!data && !error && <p className="text-zinc-500">Carregando…</p>}
      {data && (
        <>
          {open.length === 0 && (
            <Card>
              <p className="font-medium">Tudo em dia</p>
              <p className="mt-1 text-sm text-zinc-600">
                Nenhuma fatura em aberto.
                {data.account?.enabled && data.account.nextDueDate && ` A próxima vence em ${showDate(data.account.nextDueDate)} e aparece aqui 5 dias antes.`}
              </p>
            </Card>
          )}
          {open.map((i) => {
            const s = invoiceStatus(i, data.today);
            return (
              <Card key={i.id}>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {i.description} <Badge tone={s.tone}>{s.label}</Badge>
                    </p>
                    <p className="mt-1 text-2xl font-semibold tabular-nums">{brl(i.amountCents)}</p>
                    <p className="text-sm text-zinc-600">
                      {i.dueDate < data.today ? 'Venceu' : 'Vence'} em {showDate(i.dueDate)}
                      {s.detail && ` · ${s.detail}`}
                    </p>
                  </div>
                  {data.canPay ? (
                    <Button className="w-full sm:w-auto" disabled={!!paying} onClick={() => (data.ready ? pay(i.id, openPaymentTab()) : setForm({ invoiceId: i.id }))}>
                      {paying === i.id ? 'Abrindo…' : i.chargeMethod === 'boleto' && i.chargeStatus === 'pending' ? 'Ver boleto' : 'Pagar com Pix ou boleto'}
                    </Button>
                  ) : (
                    <p className="text-sm text-zinc-600">Fale com a nossa equipe para pagar.</p>
                  )}
                </div>
                {waiting && watching === i.id && (
                  <p role="status" className="mt-3 text-sm text-zinc-600">
                    O pagamento abriu em outra aba. Quando ele for confirmado, esta tela se atualiza sozinha.
                  </p>
                )}
              </Card>
            );
          })}

          {past.length > 0 && (
            <Card title="Histórico">
              <ul className="divide-y divide-zinc-100">
                {past.map((i) => {
                  const s = invoiceStatus(i, data.today);
                  return (
                    <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm first:pt-0 last:pb-0">
                      <span className="min-w-0 flex-1 basis-48">
                        {i.description}
                        <span className="block text-xs text-zinc-500">Vencimento {showDate(i.dueDate)}</span>
                      </span>
                      <span className="tabular-nums">{brl(i.amountCents)}</span>
                      <span className="flex items-center gap-2 text-xs text-zinc-500">
                        <Badge tone={s.tone}>{s.label}</Badge>
                        {s.detail}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          <Card
            title="Dados de cobrança"
            actions={
              <Button variant="ghost" onClick={() => setForm({})}>
                {data.ready ? 'Alterar' : 'Preencher'}
              </Button>
            }
          >
            {data.ready ? (
              <p className="text-sm text-zinc-600">
                {data.payer.legalName} · {data.payer.document}
                <br />
                {data.payer.street}, {data.payer.number} · {data.payer.district} · {data.payer.city}/{data.payer.state}
              </p>
            ) : (
              <p className="text-sm text-zinc-600">Faltam alguns dados para gerar o Pix ou o boleto. Já trouxemos o que está no seu cadastro.</p>
            )}
          </Card>
        </>
      )}
      {form && data && (
        <PayerModal
          title="Dados de cobrança"
          payer={data.payer}
          submitLabel={form.invoiceId ? 'Salvar e pagar' : 'Salvar'}
          onClose={() => setForm(null)}
          onSave={async (payer) => {
            const tab = form.invoiceId ? openPaymentTab() : null;
            try {
              await api('/billing/payer', { method: 'PUT', json: payer, ownError: true, ...(form.invoiceId ? { notify: false } : {}) });
            } catch (e) {
              tab?.close();
              throw e;
            }
            setForm(null);
            if (form.invoiceId) await pay(form.invoiceId, tab);
            else await load();
          }}
        />
      )}
    </div>
  );
}
