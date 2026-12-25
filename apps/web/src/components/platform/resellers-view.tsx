'use client';

import { useState, type FormEvent } from 'react';
import { Alert, Badge, Button, Card, Field, Input, Modal, Switch, Textarea } from '@/components/ui';
import { parseMoney } from '@/lib/menu-sheet';
import { platformApi, type PlatformTenant } from '@/lib/platform';
import { brl, percent, termsOf, toInput, type PlatformSettings, type Reseller } from '@/lib/reseller';
import { whatsappLink } from '@/lib/whatsapp';

/** Total do mês dos clientes ativos: quanto é cobrado, a parte da plataforma e a do revendedor. */
export function monthly(tenants: PlatformTenant[]) {
  const on = tenants.filter((t) => t.isActive);
  const sum = (k: 'totalCents' | 'platformCents' | 'resellerCents') => on.reduce((n, t) => n + t.billing[k], 0);
  return { clients: on.length, total: sum('totalCents'), platform: sum('platformCents'), reseller: sum('resellerCents') };
}

export function Tiles({ items }: { items: { label: string; value: string; hint?: string }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((i) => (
        <div key={i.label} className="rounded-xl bg-white p-4 ring-1 ring-zinc-200">
          <dt className="text-xs text-zinc-500">{i.label}</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{i.value}</dd>
          {i.hint && <dd className="mt-0.5 text-xs text-zinc-500">{i.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** "10", "7,5" -> 1000, 750 (1% = 100). null: inválido; undefined: vazio */
function parsePercent(v: string) {
  const n = parseMoney(v.replace('%', ''));
  return n != null && n > 10_000 ? null : n;
}

function SettingsCard({ settings, onSaved }: { settings: PlatformSettings; onSaved: () => void }) {
  const [form, setForm] = useState({ direct: toInput(settings.directPriceCents), min: toInput(settings.resellerMinPriceCents), rate: toInput(settings.resellerCommissionBps) });
  const [note, setNote] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm({ ...form, [k]: e.target.value });
    setNote(null);
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    const direct = parseMoney(form.direct);
    const min = parseMoney(form.min);
    const rate = parsePercent(form.rate);
    if (direct == null || min == null) return setNote({ kind: 'error', text: 'Informe os dois valores. Exemplo: 149,90' });
    if (rate == null) return setNote({ kind: 'error', text: 'A comissão vai de 0 a 100%' });
    setBusy(true);
    try {
      await platformApi('/platform/settings', { method: 'PUT', json: { directPriceCents: direct, resellerMinPriceCents: min, resellerCommissionBps: rate } });
      setNote({ kind: 'success', text: 'Valores salvos.' });
      onSaved();
    } catch (err) {
      setNote({ kind: 'error', text: (err as Error).message });
    }
    setBusy(false);
  }

  return (
    <Card title="Valores padrão">
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Mensalidade dos seus clientes (R$)" hint="Por loja, para quem é seu cliente direto">
            <Input value={form.direct} onChange={set('direct')} inputMode="decimal" />
          </Field>
          <Field label="Mínimo que a revenda cobra (R$)" hint="Por loja. O revendedor cobra este valor ou mais">
            <Input value={form.min} onChange={set('min')} inputMode="decimal" />
          </Field>
          <Field label="Sua comissão (%)" hint="Sobre o que o revendedor cobrar acima do mínimo">
            <Input value={form.rate} onChange={set('rate')} inputMode="decimal" />
          </Field>
        </div>
        <p className="text-sm text-zinc-600">Nos clientes da revenda, você fica com o mínimo mais a comissão, e o resto é do revendedor. O sistema ainda não gera cobrança: os valores servem para o controle.</p>
        {note && <Alert kind={note.kind}>{note.text}</Alert>}
        <Button className="self-start" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar valores'}
        </Button>
      </form>
    </Card>
  );
}

type Access = { name: string; email: string; phone: string | null; temporaryPassword: string };

function AccessModal({ access, onClose }: { access: Access; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const message = `Olá, ${access.name.split(' ')[0]}! Seu acesso ao painel de revenda está pronto.

Acesse: ${window.location.origin}/revenda/entrar
E-mail: ${access.email}
Senha provisória: ${access.temporaryPassword}

No primeiro acesso, o sistema pede para você criar uma senha só sua.`;
  const wa = access.phone ? whatsappLink(access.phone, message) : null;
  return (
    <Modal title="Envie o acesso" onClose={onClose} footer={<Button onClick={onClose}>Concluir</Button>}>
      <div className="flex flex-col gap-3 text-sm">
        <Alert kind="success">A senha só aparece agora: envie para {access.name} antes de fechar.</Alert>
        <pre className="whitespace-pre-wrap rounded-lg bg-zinc-50 p-3 font-mono text-xs ring-1 ring-zinc-200">{message}</pre>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => navigator.clipboard.writeText(message).then(() => setCopied(true))}>
            {copied ? 'Copiado!' : 'Copiar mensagem'}
          </Button>
          {wa && (
            <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
              Abrir no WhatsApp
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ResellerModal({ reseller, settings, onClose, onSaved }: { reseller: Reseller | null; settings: PlatformSettings; onClose: () => void; onSaved: (access?: Access) => void }) {
  const [form, setForm] = useState({
    name: reseller?.name ?? '',
    email: reseller?.email ?? '',
    phone: reseller?.phone ?? '',
    document: reseller?.document ?? '',
    notes: reseller?.notes ?? '',
    min: toInput(reseller?.minPriceCents),
    rate: toInput(reseller?.commissionBps),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    const min = parseMoney(form.min);
    const rate = parsePercent(form.rate);
    if (min === null) return setError('Mínimo inválido. Exemplo: 99,90');
    if (rate === null) return setError('A comissão vai de 0 a 100%');
    setBusy(true);
    setError('');
    const json = { name: form.name, email: form.email, phone: form.phone, document: form.document, notes: form.notes, minPriceCents: min ?? null, commissionBps: rate ?? null };
    try {
      if (reseller) {
        await platformApi(`/platform/resellers/${reseller.id}`, { method: 'PATCH', json });
        onSaved();
      } else onSaved(await platformApi<Access>('/platform/resellers', { method: 'POST', json }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={reseller ? `Editar ${reseller.name}` : 'Novo revendedor'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="reseller-form" disabled={busy}>
            {busy ? 'Salvando…' : reseller ? 'Salvar' : 'Criar acesso'}
          </Button>
        </>
      }
    >
      <form id="reseller-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome" className="sm:col-span-2">
          <Input required minLength={2} value={form.name} onChange={set('name')} />
        </Field>
        <Field label="E-mail" hint="É o login no painel de revenda">
          <Input required type="email" value={form.email} onChange={set('email')} autoCapitalize="none" autoComplete="off" />
        </Field>
        <Field label="WhatsApp (opcional)">
          <Input type="tel" value={form.phone} onChange={set('phone')} placeholder="(87) 99999-0000" />
        </Field>
        <Field label="CPF ou CNPJ (opcional)" className="sm:col-span-2">
          <Input value={form.document} onChange={set('document')} maxLength={30} />
        </Field>
        <Field label="Mínimo por loja (R$)" hint={`Vazio: o padrão, ${brl(settings.resellerMinPriceCents)}`}>
          <Input value={form.min} onChange={set('min')} inputMode="decimal" />
        </Field>
        <Field label="Sua comissão (%)" hint={`Vazio: a padrão, ${percent(settings.resellerCommissionBps)}`}>
          <Input value={form.rate} onChange={set('rate')} inputMode="decimal" />
        </Field>
        <Field label="Observações internas" hint="Só a plataforma vê" className="sm:col-span-2">
          <Textarea className="w-full" rows={2} value={form.notes} onChange={set('notes')} />
        </Field>
        {error && (
          <div className="sm:col-span-2">
            <Alert>{error}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}

export function ResellersView({
  resellers,
  settings,
  tenants,
  onChanged,
  onSeeClients,
}: {
  resellers: Reseller[] | null;
  settings: PlatformSettings | null;
  tenants: PlatformTenant[] | null;
  onChanged: () => void;
  onSeeClients: (resellerId: string) => void;
}) {
  const [editing, setEditing] = useState<Reseller | 'new' | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [error, setError] = useState('');
  if (!resellers || !settings || !tenants) return <p className="text-zinc-500">Carregando…</p>;

  const direct = monthly(tenants.filter((t) => !t.resellerId));
  const resale = monthly(tenants.filter((t) => t.resellerId));

  async function run(action: () => Promise<unknown>) {
    setError('');
    try {
      await action();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const toggle = (r: Reseller, isActive: boolean) => {
    if (!isActive && !confirm(`Desativar ${r.name}? O revendedor perde o acesso ao painel. Os clientes dele continuam funcionando.`)) return;
    void run(() => platformApi(`/platform/resellers/${r.id}`, { method: 'PATCH', json: { isActive } }));
  };
  const newPassword = (r: Reseller) => {
    if (!confirm(`Gerar uma senha nova para ${r.name}? A atual deixa de valer e a sessão aberta cai.`)) return;
    void run(async () => setAccess(await platformApi<Access>(`/platform/resellers/${r.id}/reset-password`, { method: 'POST' })));
  };

  return (
    <div className="flex flex-col gap-4">
      {error && <Alert>{error}</Alert>}
      <Tiles
        items={[
          { label: 'Seu total por mês', value: brl(direct.total + resale.platform), hint: 'Clientes ativos' },
          { label: 'Clientes diretos', value: brl(direct.total), hint: `${direct.clients} ${direct.clients === 1 ? 'cliente' : 'clientes'}` },
          { label: 'Sua parte nas revendas', value: brl(resale.platform), hint: `${resale.clients} ${resale.clients === 1 ? 'cliente' : 'clientes'}` },
          { label: 'Parte dos revendedores', value: brl(resale.reseller), hint: `De ${brl(resale.total)} cobrados` },
        ]}
      />
      <SettingsCard key={JSON.stringify(settings)} settings={settings} onSaved={onChanged} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Revendedores</h2>
        <Button onClick={() => setEditing('new')}>+ Novo revendedor</Button>
      </div>
      {!resellers.length && <p className="rounded-xl bg-white p-8 text-center text-zinc-500 ring-1 ring-zinc-200">Nenhum revendedor ainda. Defina os valores acima e crie o primeiro acesso.</p>}
      <ul className="flex flex-col gap-3">
        {resellers.map((r) => {
          const own = tenants.filter((t) => t.resellerId === r.id);
          const m = monthly(own);
          const t = termsOf(r, settings);
          const below = own.filter((c) => c.billing.belowMin).length;
          return (
            <li key={r.id} className="flex flex-col gap-3 rounded-xl bg-white p-4 ring-1 ring-zinc-200 lg:flex-row lg:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {r.name}
                  {!r.isActive && <Badge>Sem acesso</Badge>}
                  {r.isActive && !r.lastLoginAt && <Badge tone="amber">Ainda não entrou</Badge>}
                </p>
                <p className="text-sm break-words text-zinc-500">{[r.email, r.phone].filter(Boolean).join(' · ')}</p>
                <p className="mt-1 text-sm text-zinc-600">
                  Mínimo {brl(t.minPriceCents)} por loja, comissão de {percent(t.commissionBps)}
                </p>
                {below > 0 && <p className="mt-1 text-sm text-red-600">{below === 1 ? '1 cliente está' : `${below} clientes estão`} abaixo do mínimo</p>}
              </div>
              <div className="text-sm lg:w-52">
                <button type="button" className="font-medium text-amber-700 hover:underline" onClick={() => onSeeClients(r.id)}>
                  {m.clients} {m.clients === 1 ? 'cliente ativo' : 'clientes ativos'}
                </button>
                <p className="text-zinc-600">Sua parte: {brl(m.platform)}</p>
                <p className="text-zinc-600">Dele: {brl(m.reseller)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" className="py-1 text-xs" onClick={() => setEditing(r)}>
                  Editar
                </Button>
                <Button variant="ghost" className="py-1 text-xs" onClick={() => newPassword(r)}>
                  Nova senha
                </Button>
                <Switch label={r.isActive ? `Desativar ${r.name}` : `Reativar ${r.name}`} checked={r.isActive} onChange={(v) => toggle(r, v)} />
              </div>
            </li>
          );
        })}
      </ul>
      {editing && (
        <ResellerModal
          reseller={editing === 'new' ? null : editing}
          settings={settings}
          onClose={() => setEditing(null)}
          onSaved={(a) => {
            setEditing(null);
            if (a) setAccess(a);
            onChanged();
          }}
        />
      )}
      {access && <AccessModal access={access} onClose={() => setAccess(null)} />}
    </div>
  );
}
