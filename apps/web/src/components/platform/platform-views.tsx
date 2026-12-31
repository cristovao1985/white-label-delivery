'use client';

import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Field, Input, Modal, Select, Switch, Textarea } from '@/components/ui';
import { auth } from '@/lib/api';
import { tenantPath } from '@/lib/catalog-path';
import { formatPhone } from '@/lib/orders';
import { isStandalone } from '@/lib/pwa';
import { brl, useClients } from '@/lib/reseller';
import { loginLines } from '@/lib/whatsapp';
import { BillingModal } from './billing-modal';
import { MODULE_LABEL, STATUS_LABEL, matches, menuPlatformLabel, platformApi, slugify, type PlatformModule, type PlatformTenant, type RequestStatus, type SignupRequest } from '@/lib/platform';

const STATUS_TONE: Record<RequestStatus, 'amber' | 'brand' | 'emerald' | 'zinc'> = { new: 'amber', contacted: 'brand', approved: 'emerald', rejected: 'zinc' };

const FILTERS: { id: RequestStatus | ''; label: string }[] = [
  { id: 'new', label: 'Novas' },
  { id: 'contacted', label: 'Em contato' },
  { id: 'approved', label: 'Viraram cliente' },
  { id: 'rejected', label: 'Recusadas' },
  { id: '', label: 'Todas' },
];

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const digits = (s: string) => s.replace(/\D/g, '');
/** Link do WhatsApp para o telefone informado (Brasil se vier sem DDI). */
const whatsapp = (phone: string, text?: string) => {
  const d = digits(phone);
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
};

// ============================================================ solicitações

export function RequestList({
  data,
  status,
  onStatus,
  onChanged,
  onApprove,
}: {
  data: { requests: SignupRequest[]; counts: Partial<Record<RequestStatus, number>> } | null;
  status: RequestStatus | '';
  onStatus: (s: RequestStatus | '') => void;
  onChanged: () => void;
  onApprove: (r: SignupRequest) => void;
}) {
  const [q, setQ] = useState('');
  const list = data?.requests.filter((r) => matches(q, [r.businessName, r.contactName, r.email, r.city, r.state, r.segment, r.notes, r.phone]));
  return (
    <>
      <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por negócio, contato, telefone, e-mail ou cidade" aria-label="Buscar solicitação" className="bg-white" />
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id || 'all'}
            onClick={() => onStatus(f.id)}
            className={`rounded-full px-3 py-1.5 text-sm ${status === f.id ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-100'}`}
          >
            {f.label}
            {f.id && data?.counts[f.id] ? <span className="ml-1.5 opacity-70">{data.counts[f.id]}</span> : null}
          </button>
        ))}
      </div>
      {!data && <p className="text-zinc-500">Carregando…</p>}
      {list?.length === 0 && <p className="rounded-xl bg-white p-8 text-center text-zinc-500 ring-1 ring-zinc-200">{q ? 'Nenhuma solicitação com essa busca neste filtro.' : 'Nenhuma solicitação aqui.'}</p>}
      <div className="flex flex-col gap-3">
        {list?.map((r) => (
          <RequestCard key={r.id} request={r} onChanged={onChanged} onApprove={() => onApprove(r)} />
        ))}
      </div>
    </>
  );
}

function RequestCard({ request: r, onChanged, onApprove }: { request: SignupRequest; onChanged: () => void; onApprove: () => void }) {
  const [notes, setNotes] = useState(r.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function patch(body: { status?: RequestStatus; notes?: string | null }) {
    setBusy(true);
    setError('');
    try {
      await platformApi(`/platform/signup-requests/${r.id}`, { method: 'PATCH', json: body });
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-zinc-200">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        {r.hasLogo && <RequestLogo id={r.id} />}
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold">
            {r.businessName}
            <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
          </h3>
          <p className="text-sm text-zinc-600">
            {r.segment} · {r.storesCount} loja(s) · {r.city}/{r.state}
          </p>
        </div>
        <span className="text-xs text-zinc-500">{when(r.createdAt)}</span>
      </div>
      <div className="mt-3 grid gap-1 text-sm sm:grid-cols-3">
        <span>{r.contactName}</span>
        <a href={whatsapp(r.phone)} target="_blank" rel="noreferrer" className="text-amber-700 hover:underline">
          {r.phone}
        </a>
        <a href={`mailto:${r.email}`} className="truncate text-amber-700 hover:underline">
          {r.email}
        </a>
      </div>
      {r.menuPlatform && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">
          <strong>Cardápio atual:</strong> {menuPlatformLabel(r.menuPlatform)}
          {r.menuUrl && (
            <a href={r.menuUrl} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate underline">
              {r.menuUrl.replace(/^https?:\/\//, '')}
            </a>
          )}
        </p>
      )}
      {!!r.neighborhoods?.length && (
        <details className="mt-3 rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
          <summary className="cursor-pointer font-medium">Entrega em {r.neighborhoods.length === 1 ? '1 bairro' : `${r.neighborhoods.length} bairros`}</summary>
          <p className="mt-1">{r.neighborhoods.join(', ')}</p>
        </details>
      )}
      {r.message && <p className="mt-3 rounded-lg bg-zinc-50 p-3 text-sm text-zinc-700">&ldquo;{r.message}&rdquo;</p>}
      <div className="mt-3 flex flex-col gap-2">
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anotações internas (ex.: liguei, vai mandar o cardápio)" className="min-h-14 text-sm" />
        <div className="flex flex-wrap items-center gap-2">
          {notes !== (r.notes ?? '') && (
            <Button variant="ghost" className="py-1 text-xs" disabled={busy} onClick={() => patch({ notes: notes.trim() || null })}>
              Salvar anotação
            </Button>
          )}
          <span className="ml-auto flex flex-wrap gap-2">
            {r.status === 'new' && (
              <Button variant="ghost" className="py-1 text-xs" disabled={busy} onClick={() => patch({ status: 'contacted' })}>
                Marcar em contato
              </Button>
            )}
            {(r.status === 'new' || r.status === 'contacted') && (
              <>
                <Button variant="danger" className="py-1 text-xs" disabled={busy} onClick={() => confirm(`Recusar a solicitação de ${r.businessName}?`) && patch({ status: 'rejected' })}>
                  Recusar
                </Button>
                <Button className="py-1 text-xs" disabled={busy} onClick={onApprove}>
                  Criar conta
                </Button>
              </>
            )}
            {r.status === 'rejected' && (
              <Button variant="ghost" className="py-1 text-xs" disabled={busy} onClick={() => patch({ status: 'new' })}>
                Reabrir
              </Button>
            )}
          </span>
        </div>
        {error && <Alert>{error}</Alert>}
      </div>
    </article>
  );
}

/** Logo enviada no formulário (carregada à parte: pode ser uma imagem grande). */
function RequestLogo({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    platformApi<{ logoUrl: string | null }>(`/platform/signup-requests/${id}/logo`)
      .then((r) => alive && setSrc(r.logoUrl))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id]);
  if (!src) return <span className="h-12 w-12 shrink-0 animate-pulse rounded-xl bg-zinc-100" />;
  return (
    <a href={src} target="_blank" rel="noreferrer" title="Abrir a logo" download={src.startsWith('data:') ? 'logo' : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Logo enviada" className="h-12 w-12 shrink-0 rounded-xl bg-white object-contain ring-1 ring-zinc-200" />
    </a>
  );
}

// ============================================================ aprovação

/** Cria a conta do cliente e mostra a senha provisória uma única vez. */
export function ApproveModal({ request: r, onClose, onDone }: { request: SignupRequest; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ businessName: r.businessName, slug: slugify(r.businessName), ownerName: r.contactName, ownerEmail: r.email });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ slug: string; ownerEmail: string; temporaryPassword: string; emailSent: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function create() {
    setBusy(true);
    setError('');
    try {
      setResult(await platformApi(`/platform/signup-requests/${r.id}/approve`, { method: 'POST', json: form }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const loginUrl = typeof window === 'undefined' ? '/painel/entrar' : `${window.location.origin}/painel/entrar`;
  const message = result
    ? `Olá, ${form.ownerName.split(' ')[0]}! Sua conta está pronta.\n\nAcesse: ${loginUrl}\nE-mail: ${result.ownerEmail}\nSenha provisória: ${result.temporaryPassword}\n\nNo primeiro acesso, o sistema pede para você criar uma senha só sua. Depois, cadastre sua loja e o cardápio.`
    : '';

  if (result) {
    return (
      <Modal title="Conta criada" onClose={onDone} footer={<Button onClick={onDone}>Concluir</Button>}>
        <div className="flex flex-col gap-3 text-sm">
          <Alert kind="success">A conta de {form.businessName} foi criada. A senha provisória só aparece agora: envie ao cliente antes de fechar.</Alert>
          <p className={result.emailSent ? 'text-emerald-700' : 'text-amber-700'}>
            {result.emailSent
              ? `E-mail de boas-vindas enviado para ${result.ownerEmail}, com um link para o cliente criar a própria senha (vale 3 dias).`
              : 'O e-mail de boas-vindas não foi enviado (SMTP não configurado ou falhou). Envie a mensagem abaixo pelo WhatsApp.'}
          </p>
          <pre className="whitespace-pre-wrap rounded-lg bg-zinc-50 p-3 font-mono text-xs ring-1 ring-zinc-200">{message}</pre>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                navigator.clipboard.writeText(message).then(() => setCopied(true));
              }}
            >
              {copied ? 'Copiado!' : 'Copiar mensagem'}
            </Button>
            <a href={whatsapp(r.phone, message)} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
              Abrir no WhatsApp
            </a>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={`Criar conta: ${r.businessName}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={create} disabled={busy || !form.slug}>
            {busy ? 'Criando…' : 'Criar conta'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Nome do negócio">
          <Input value={form.businessName} onChange={set('businessName')} />
        </Field>
        <Field label="Endereço do cardápio" hint={`É o link do cardápio: ${typeof window === 'undefined' ? '' : window.location.host}/${form.slug || '…'}. Quanto mais curto, melhor.`}>
          <Input value={form.slug} onChange={(e) => setForm((f) => ({ ...f, slug: slugify(e.target.value) }))} autoCapitalize="none" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome do dono">
            <Input value={form.ownerName} onChange={set('ownerName')} />
          </Field>
          <Field label="E-mail de acesso">
            <Input type="email" value={form.ownerEmail} onChange={set('ownerEmail')} />
          </Field>
        </div>
        <p className="text-xs text-zinc-500">
          Uma senha provisória é gerada. O cliente cadastra as lojas e o cardápio no painel.
          {r.hasLogo && ' A logo enviada no formulário já vai para a Identidade visual.'}
          {!!r.neighborhoods?.length && ' Os bairros marcados entram na primeira loja, desativados até ele definir a taxa.'}
        </p>
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  );
}

// ============================================================ clientes

/** Senha provisória nova: mensagem pronta para copiar ou abrir no WhatsApp (mostrada uma única vez). */
function NewPasswordModal({ data, phone, onClose }: { data: { tenantName: string; slug: string; ownerName: string; ownerEmail: string | null; ownerPhone: string | null; temporaryPassword: string }; phone: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const loginUrl = `${window.location.origin}/painel/entrar`;
  const message = `Olá, ${data.ownerName.split(' ')[0]}! Redefinimos a senha do painel de ${data.tenantName}.

Acesse: ${loginUrl}
${loginLines(data.ownerEmail, data.ownerPhone)}
Senha provisória: ${data.temporaryPassword}

Ao entrar, o sistema pede para você criar uma senha nova.`;
  return (
    <Modal title="Senha redefinida" onClose={onClose} footer={<Button onClick={onClose}>Concluir</Button>}>
      <div className="flex flex-col gap-3 text-sm">
        <Alert kind="success">A senha antiga deixou de valer. A provisória só aparece agora: envie ao cliente antes de fechar.</Alert>
        <pre className="whitespace-pre-wrap rounded-lg bg-zinc-50 p-3 font-mono text-xs ring-1 ring-zinc-200">{message}</pre>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => navigator.clipboard.writeText(message).then(() => setCopied(true))}>
            {copied ? 'Copiado!' : 'Copiar mensagem'}
          </Button>
          {phone && (
            <a href={whatsapp(phone, message)} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
              Abrir no WhatsApp
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** "5587991412275" (como fica guardado) -> "(87) 99141-2275" */
const showPhone = (p: string | null) => (p ? formatPhone(p.replace(/^55(?=\d{10,11}$)/, '')) : '');

/** Troca o e-mail e/ou WhatsApp com que o dono entra no painel. A senha continua a mesma. */
/**
 * Endereço do catálogo do cliente: subdomínio da plataforma ou domínio próprio. Com ele, o painel do cliente
 * gera os links curtos (Divulgar, QR Code, Ver catálogo). Só salvar depois de o endereço abrir com HTTPS.
 */
function DomainModal({ tenant, onClose, onSaved }: { tenant: PlatformTenant; onClose: () => void; onSaved: () => void }) {
  const root = typeof window === 'undefined' ? '' : window.location.hostname.replace(/^(www|app)\./, '');
  const suggestion = root && !root.includes('localhost') ? `${tenant.slug}.${root}` : '';
  const [domain, setDomain] = useState(tenant.customDomain ?? suggestion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(value: string | null) {
    setBusy(true);
    setError('');
    try {
      await platformApi(`/platform/tenants/${tenant.id}/domain`, { method: 'PUT', json: { domain: value } });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const clean = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return (
    <Modal
      title={`Endereço do catálogo · ${tenant.name}`}
      onClose={onClose}
      footer={
        <>
          {tenant.customDomain && (
            <Button variant="danger" className="mr-auto" disabled={busy} onClick={() => confirm('Voltar ao link da plataforma? O endereço curto deixa de ser usado nos links do painel.') && save(null)}>
              Remover
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={busy || !clean} onClick={() => save(clean)}>
            {busy ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <Field label="Endereço" hint={suggestion ? `Subdomínio da plataforma: ${suggestion}, ou um nome mais curto · ou o domínio do cliente (ex.: pedidos.sualoja.com.br)` : 'ex.: pedidos.sualoja.com.br'}>
          <Input value={domain} onChange={(e) => setDomain(e.target.value)} autoCapitalize="none" placeholder={suggestion || 'pedidos.sualoja.com.br'} />
        </Field>
        <ol className="list-decimal space-y-1 pl-5 text-zinc-600">
          <li>
            No Easypanel, adicione <strong>{clean || 'o endereço'}</strong> no serviço do site (HTTPS ligado, porta 3000).
          </li>
          <li>
            Domínio do cliente: ele aponta o domínio para o IP do servidor. Subdomínio da plataforma: o curinga <code>*</code> do DNS já cobre.
          </li>
          <li>
            Abra{' '}
            {clean ? (
              <a href={`https://${clean}`} target="_blank" rel="noreferrer" className="text-amber-700 underline">
                https://{clean}
              </a>
            ) : (
              'o endereço'
            )}{' '}
            e confira se carrega o catálogo com o cadeado.
          </li>
          <li>Salve aqui: o painel do cliente passa a gerar os links curtos (Divulgar, QR Code, Ver catálogo). Os links antigos continuam funcionando.</li>
        </ol>
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  );
}

function OwnerLoginModal({ tenant, onClose }: { tenant: PlatformTenant; onClose: () => void }) {
  const { api, base } = useClients();
  const [current, setCurrent] = useState<{ name: string; email: string | null; phone: string | null } | null>(null);
  const [form, setForm] = useState({ email: '', phone: '' });
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api<{ name: string; email: string | null; phone: string | null }>(`${base}/tenants/${tenant.id}/owner-login`)
      .then((o) => {
        if (!alive) return;
        setCurrent(o);
        setForm({ email: o.email ?? '', phone: showPhone(o.phone) });
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [tenant.id, api, base]);

  async function save() {
    setError('');
    if (!form.email.trim() && !form.phone.trim()) return setError('Informe o e-mail ou o WhatsApp: é o login do dono');
    setBusy(true);
    try {
      const o = await api<{ name: string; email: string | null; phone: string | null }>(`${base}/tenants/${tenant.id}/owner-login`, {
        method: 'PUT',
        json: { email: form.email.trim() || undefined, phone: form.phone.trim() || undefined },
      });
      setCurrent(o);
      setForm({ email: o.email ?? '', phone: showPhone(o.phone) });
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Login do dono · ${tenant.name}`}
      onClose={onClose}
      footer={
        saved ? (
          <Button onClick={onClose}>Concluir</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={busy || !current}>
              {busy ? 'Salvando…' : 'Salvar'}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        {!current && !error && <p className="text-zinc-500">Carregando…</p>}
        {current && (
          <>
            <p className="text-zinc-600">
              Dono: <strong>{current.name}</strong>. Ele entra no painel com o e-mail ou o WhatsApp abaixo. A senha não muda.
            </p>
            <Field label="E-mail" hint="Deixe vazio para entrar só pelo WhatsApp">
              <Input type="email" value={form.email} disabled={saved} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="dono@email.com" />
            </Field>
            <Field label="WhatsApp" hint="Com DDD. Deixe vazio para entrar só pelo e-mail">
              <Input type="tel" value={form.phone} disabled={saved} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} placeholder="(87) 99999-0000" />
            </Field>
          </>
        )}
        {saved && <Alert kind="success">Login alterado. O login antigo deixou de valer; avise o cliente. A troca fica registrada no histórico.</Alert>}
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}

/** Apps de delivery liberados em cada loja do cliente (contratados à parte, loja por loja). */
function IntegrationsModal({ tenant, onClose }: { tenant: PlatformTenant; onClose: () => void }) {
  type Flags = { ifood: boolean; quero: boolean; ninetyNine: boolean; base87: boolean; kds: boolean; totem: boolean; paperTab: boolean; tv: boolean };
  type Row = { id: string; name: string; slug: string; isActive: boolean } & Flags;
  type App = keyof Flags;
  const APP_LABEL: Record<App, string> = { ifood: 'iFood', quero: 'Quero Delivery', ninetyNine: '99Food', base87: 'Base87', kds: 'Monitor da cozinha', totem: 'Totem', paperTab: 'Comanda de papel', tv: 'Oxe TV' };
  const MODULE_OFF: Partial<Record<App, string>> = {
    base87: 'O atendente de IA deixa de ver o cardápio e de lançar pedidos nesta loja.',
    kds: 'As TVs da cozinha conectadas param de abrir e o menu Monitor da cozinha some do painel.',
    totem: 'Os totens conectados param de abrir e não dá para conectar outros.',
    paperTab: 'A comanda para marcar à mão some da página Comandas e a leitura pela câmera deixa de lançar pedidos.',
    tv: 'As TVs do salão conectadas saem do ar e o menu Oxe TV some do painel.',
  };
  const [stores, setStores] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    platformApi<Row[]>(`/platform/tenants/${tenant.id}/stores`)
      .then((s) => alive && setStores(s))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [tenant.id]);

  async function set(s: Row, app: App, on: boolean) {
    const label = APP_LABEL[app];
    const art = app === 'ninetyNine' || app === 'base87' || app === 'paperTab' || app === 'tv' ? 'a' : 'o';
    const effect = MODULE_OFF[app] ?? `Os pedidos novos d${art} ${label} deixam de entrar nesta loja.`;
    if (!on && !confirm(`Bloquear ${art} ${label} em ${s.name}? ${effect}`)) return;
    setError('');
    setSaving(s.id);
    try {
      const r = await platformApi<Flags>(`/platform/tenants/${tenant.id}/stores/${s.id}/integrations`, {
        method: 'PUT',
        json: { ifood: s.ifood, quero: s.quero, ninetyNine: s.ninetyNine, base87: s.base87, kds: s.kds, totem: s.totem, paperTab: s.paperTab, tv: s.tv, [app]: on },
      });
      setStores((list) => list?.map((x) => (x.id === s.id ? { ...x, ...r } : x)) ?? null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(null);
    }
  }

  return (
    <Modal title={`Integrações e recursos · ${tenant.name}`} onClose={onClose} footer={<Button onClick={onClose}>Concluir</Button>}>
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-zinc-600">
          Libere o iFood, a 99Food, a Quero Delivery e a Base87 (atendente de IA no WhatsApp) em cada loja que contratou. Liberado, o dono liga a integração em Lojas → Integrações. Bloqueado, a loja não consegue ligar
          nem trazer o cardápio, e os pedidos novos daquele app deixam de entrar.
        </p>
        {!stores && !error && <p className="text-zinc-500">Carregando…</p>}
        {stores && !stores.length && <p className="text-zinc-500">Este cliente ainda não tem lojas.</p>}
        {stores && stores.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-zinc-500">
              <tr>
                <th className="py-1 font-medium">Loja</th>
                <th className="py-1 text-center font-medium">iFood</th>
                <th className="py-1 text-center font-medium">99Food</th>
                <th className="py-1 text-center font-medium">Quero</th>
                <th className="py-1 text-center font-medium">Base87</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {stores.map((s) => (
                <tr key={s.id} className={s.isActive ? '' : 'text-zinc-400'}>
                  <td className="py-2">
                    {s.name}
                    {!s.isActive && <span className="ml-1 text-xs">(desativada)</span>}
                  </td>
                  <td className="py-2 text-center">
                    <span className={saving === s.id ? 'pointer-events-none opacity-50' : ''}>
                      <Switch label={`iFood em ${s.name}`} checked={s.ifood} onChange={(v) => set(s, 'ifood', v)} />
                    </span>
                  </td>
                  <td className="py-2 text-center">
                    <span className={saving === s.id ? 'pointer-events-none opacity-50' : ''}>
                      <Switch label={`99Food em ${s.name}`} checked={s.ninetyNine} onChange={(v) => set(s, 'ninetyNine', v)} />
                    </span>
                  </td>
                  <td className="py-2 text-center">
                    <span className={saving === s.id ? 'pointer-events-none opacity-50' : ''}>
                      <Switch label={`Quero Delivery em ${s.name}`} checked={s.quero} onChange={(v) => set(s, 'quero', v)} />
                    </span>
                  </td>
                  <td className="py-2 text-center">
                    <span className={saving === s.id ? 'pointer-events-none opacity-50' : ''}>
                      <Switch label={`Base87 em ${s.name}`} checked={s.base87} onChange={(v) => set(s, 'base87', v)} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {stores && stores.length > 0 && (
          <>
            <p className="mt-2 text-zinc-600">
              <strong>Recursos</strong> (contratados à parte): liberado, o menu aparece no painel da loja. Bloqueado, o menu some, as telas conectadas param de abrir e o servidor recusa o uso.
            </p>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-zinc-500">
                <tr>
                  <th className="py-1 font-medium">Loja</th>
                  <th className="py-1 text-center font-medium">Monitor da cozinha</th>
                  <th className="py-1 text-center font-medium">Totem</th>
                  <th className="py-1 text-center font-medium">Comanda de papel</th>
                  <th className="py-1 text-center font-medium">Oxe TV</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {stores.map((s) => (
                  <tr key={s.id} className={s.isActive ? '' : 'text-zinc-400'}>
                    <td className="py-2">
                      {s.name}
                      {!s.isActive && <span className="ml-1 text-xs">(desativada)</span>}
                    </td>
                    {(['kds', 'totem', 'paperTab', 'tv'] as const).map((m) => (
                      <td key={m} className="py-2 text-center">
                        <span className={saving === s.id ? 'pointer-events-none opacity-50' : ''}>
                          <Switch label={`${APP_LABEL[m]} em ${s.name}`} checked={s[m]} onChange={(v) => set(s, m, v)} />
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}

/** Menu "Mais" de cada cliente: abre por cima da tabela (posição fixa, não é cortado pela rolagem). */
function RowMenu({ items }: { items: { label: string; onClick: () => void }[] }) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [pos]);
  function toggle(e: React.MouseEvent<HTMLButtonElement>) {
    if (pos) return setPos(null);
    const b = e.currentTarget.getBoundingClientRect();
    const below = window.innerHeight - b.bottom > 44 * items.length + 16;
    setPos({ top: below ? b.bottom + 4 : b.top - 4 - 40 * items.length - 8, right: window.innerWidth - b.right });
  }
  return (
    <>
      <Button variant="ghost" className="whitespace-nowrap px-2.5 py-1 text-xs" onClick={toggle} aria-haspopup="menu" aria-expanded={!!pos}>
        Mais ▾
      </Button>
      {pos && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setPos(null)} />
          <div role="menu" className="fixed z-50 min-w-48 rounded-lg bg-white py-1 shadow-lg ring-1 ring-zinc-200" style={{ top: pos.top, right: pos.right }}>
            {items.map((it) => (
              <button
                key={it.label}
                role="menuitem"
                className="block w-full px-4 py-2 text-left text-sm hover:bg-zinc-50"
                onClick={() => {
                  setPos(null);
                  it.onClick();
                }}
              >
                {it.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

const DAY = 86_400_000;
/** dias desde o último pedido (null: nunca vendeu) */
const idleDays = (t: PlatformTenant) => (t.lastOrderAt ? Math.floor((Date.now() - new Date(t.lastOrderAt).getTime()) / DAY) : null);
const selling = (t: PlatformTenant) => t.isActive && (idleDays(t) ?? 99) < 7;

const TENANT_FILTERS: { id: string; label: string; test: (t: PlatformTenant) => boolean; hint: string }[] = [
  { id: 'all', label: 'Todos', test: () => true, hint: 'Todos os clientes' },
  { id: 'selling', label: 'Vendendo', test: selling, hint: 'Com pedido nos últimos 7 dias' },
  { id: 'idle', label: 'Parados', test: (t) => t.isActive && !!t.lastOrderAt && !selling(t), hint: 'Já venderam, mas estão há 7 dias ou mais sem pedido' },
  { id: 'never', label: 'Nunca venderam', test: (t) => t.isActive && !t.lastOrderAt, hint: 'Ativos, sem nenhum pedido até hoje' },
  { id: 'off', label: 'Desativados', test: (t) => !t.isActive, hint: 'Painel e catálogo desligados' },
];

const TENANT_SORTS: Record<string, { label: string; by: (a: PlatformTenant, b: PlatformTenant) => number }> = {
  recent: { label: 'Mais novos', by: (a, b) => b.createdAt.localeCompare(a.createdAt) },
  name: { label: 'Nome (A a Z)', by: (a, b) => a.name.localeCompare(b.name, 'pt-BR') },
  orders: { label: 'Mais pedidos', by: (a, b) => b.orders30d - a.orders30d },
  last: { label: 'Último pedido', by: (a, b) => (b.lastOrderAt ?? '').localeCompare(a.lastOrderAt ?? '') },
};

function LastOrder({ tenant: t }: { tenant: PlatformTenant }) {
  const d = idleDays(t);
  if (d === null) return <span className="text-zinc-400">Nenhum pedido</span>;
  const tone = !t.isActive ? '' : d < 7 ? 'text-emerald-700' : d < 30 ? 'text-amber-700' : 'text-red-600';
  return (
    <>
      <span className="block">{t.orders30d} em 30 dias</span>
      <span className={`block text-xs ${tone}`} title={new Date(t.lastOrderAt!).toLocaleString('pt-BR')}>
        Último {d === 0 ? 'nas últimas 24 h' : d === 1 ? 'há 1 dia' : `há ${d} dias`}
      </span>
    </>
  );
}

/** Lista de clientes: da plataforma (todos) ou do revendedor (só os dele), conforme o ClientsProvider. */
export function TenantList({ tenants, onChanged, initialReseller = '' }: { tenants: PlatformTenant[] | null; onChanged: () => void; initialReseller?: string }) {
  const scope = useClients();
  const { api, base } = scope;
  const admin = scope.kind === 'platform';
  const resellers = scope.kind === 'platform' ? scope.resellers : [];
  const [reseller, setReseller] = useState(initialReseller);
  const [billingOf, setBillingOf] = useState<PlatformTenant | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [city, setCity] = useState('');
  const [module, setModule] = useState<PlatformModule | 'none' | ''>('');
  const [sort, setSort] = useState('recent');
  const [loginOf, setLoginOf] = useState<PlatformTenant | null>(null);
  const [domainOf, setDomainOf] = useState<PlatformTenant | null>(null);
  const [integrationsOf, setIntegrationsOf] = useState<PlatformTenant | null>(null);
  const [newPassword, setNewPassword] = useState<{ data: Parameters<typeof NewPasswordModal>[0]['data']; phone: string | null } | null>(null);
  if (!tenants) return <p className="text-zinc-500">Carregando…</p>;

  const cityOf = (t: PlatformTenant) => (t.city ? `${t.city.trim()}/${t.state}` : '');
  const cities = [...new Set(tenants.map(cityOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  // os números dos botões já consideram a busca e os outros filtros
  const found = tenants.filter(
    (t) =>
      matches(q, [t.name, t.slug, t.customDomain, t.contactName, t.city, t.state, t.segment, t.phone]) &&
      (!city || cityOf(t) === city) &&
      (!reseller || (reseller === 'direct' ? !t.resellerId : t.resellerId === reseller)) &&
      (!module || (module === 'none' ? !t.modules.length : t.modules.includes(module))),
  );
  const list = found.filter(TENANT_FILTERS.find((f) => f.id === filter)!.test).sort(TENANT_SORTS[sort].by);
  const filtered = !!(q || city || reseller || module || filter !== 'all');
  const clear = () => {
    setQ('');
    setCity('');
    setReseller('');
    setModule('');
    setFilter('all');
  };

  async function resetPassword(t: PlatformTenant) {
    if (!confirm(`Gerar uma senha nova para o dono de ${t.name}? A senha atual deixa de valer.`)) return;
    setError('');
    try {
      const data = await api<Parameters<typeof NewPasswordModal>[0]['data']>(`${base}/tenants/${t.id}/reset-owner-password`, { method: 'POST' });
      setNewPassword({ data, phone: t.phone });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** Abre o painel do cliente em outra aba, como suporte (sessão de 2 horas, registrada). */
  async function support(t: PlatformTenant) {
    const reason = prompt(`Entrar no painel de ${t.name} como suporte.

Motivo (opcional, fica registrado):`);
    if (reason === null) return;
    setError('');
    try {
      const r = await api<{ accessToken: string; tenantName: string }>(`${base}/tenants/${t.id}/support-access`, {
        method: 'POST',
        json: { reason: reason.trim() || undefined },
      });
      auth.setSupport(r.accessToken, r.tenantName);
      // no app instalado não há abas: abre na mesma janela ("Sair do modo suporte" traz de volta)
      // recarrega limpo, como na aba nova
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      if (isStandalone()) window.location.assign('/painel');
      else window.open('/painel', '_blank');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function toggle(t: PlatformTenant, isActive: boolean) {
    if (!isActive && !confirm(`Desativar ${t.name}? O painel e o catálogo deixam de funcionar até reativar.`)) return;
    setError('');
    try {
      await api(`${base}/tenants/${t.id}`, { method: 'PATCH', json: { isActive } });
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {error && <Alert>{error}</Alert>}
      <div className="grid gap-2 sm:grid-cols-2 lg:flex">
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, contato ou telefone" aria-label="Buscar cliente" className="bg-white lg:min-w-0 lg:flex-1" />
        <Select value={city} onChange={(e) => setCity(e.target.value)} aria-label="Cidade" className="bg-white lg:w-auto">
          <option value="">Todas as cidades</option>
          {cities.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
        {resellers.length > 0 && (
          <Select value={reseller} onChange={(e) => setReseller(e.target.value)} aria-label="Revenda" className="bg-white lg:w-auto">
            <option value="">Todas as revendas</option>
            <option value="direct">Só os diretos</option>
            {resellers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        )}
        <Select value={module} onChange={(e) => setModule(e.target.value as PlatformModule)} aria-label="Integração ou recurso liberado" className="bg-white lg:w-auto">
          <option value="">Qualquer recurso</option>
          {Object.entries(MODULE_LABEL).map(([id, label]) => (
            <option key={id} value={id}>
              Com {label}
            </option>
          ))}
          <option value="none">Sem nada liberado</option>
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar" className="bg-white lg:w-auto">
          {Object.entries(TENANT_SORTS).map(([id, s]) => (
            <option key={id} value={id}>
              {s.label}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {TENANT_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            title={f.hint}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`rounded-full px-3 py-1.5 text-sm ${filter === f.id ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-100'}`}
          >
            {f.label} <span className="ml-1 opacity-70">{found.filter(f.test).length}</span>
          </button>
        ))}
        {filtered && (
          <button type="button" onClick={clear} className="px-2 py-1.5 text-sm text-amber-700 hover:underline">
            Limpar filtros
          </button>
        )}
      </div>
      {!list.length && <p className="rounded-xl bg-white p-8 text-center text-zinc-500 ring-1 ring-zinc-200">{filtered ? 'Nenhum cliente com esses filtros.' : 'Nenhum cliente ainda.'}</p>}
      <div className={list.length ? "overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-zinc-200" : 'hidden'}>
        <table className="block w-full text-sm md:table md:min-w-[820px]">
          <thead className="hidden bg-zinc-50 text-left md:table-header-group text-xs text-zinc-500">
            <tr>
              <th className="px-4 py-2 font-medium">Cliente</th>
              <th className="px-4 py-2 font-medium">Contato</th>
              <th className="px-4 py-2 font-medium">Pedidos</th>
              <th className="px-4 py-2 font-medium">Mensalidade</th>
              <th className="hidden px-4 py-2 font-medium xl:table-cell">Desde</th>
              <th className="px-4 py-2 text-center font-medium">Ativo</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="block divide-y divide-zinc-100 md:table-row-group">
            {list.map((t) => (
              // no celular cada cliente vira um cartão
              <tr key={t.id} className={`grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 p-4 md:table-row ${t.isActive ? '' : 'text-zinc-400'}`}>
                <td className="md:px-4 md:py-2.5">
                  <span className="font-medium">{t.name}</span>
                  <a
                    href={t.customDomain ? `https://${t.customDomain}` : tenantPath(t.slug)}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-xs text-amber-700 hover:underline"
                  >
                    {t.customDomain ?? tenantPath(t.slug)}
                  </a>
                  <span className="block text-xs text-zinc-500">
                    {t.stores === 0 ? 'Sem loja ativa' : t.stores === 1 ? '1 loja' : `${t.stores} lojas`}
                    {t.modules.length > 0 && ` · ${t.modules.map((m) => MODULE_LABEL[m]).join(', ')}`}
                  </span>
                  {admin && t.resellerId && <span className="block text-xs font-medium text-zinc-700">Revenda: {resellers.find((r) => r.id === t.resellerId)?.name ?? '…'}</span>}
                  {!admin && t.platformBlocked && <span className="block text-xs text-red-600">Desativado pela plataforma</span>}
                </td>
                <td className="order-1 md:px-4 md:py-2.5">
                  {t.contactName ?? (t.phone ? '' : '—')}
                  {t.phone && (
                    <a href={whatsapp(t.phone)} target="_blank" rel="noreferrer" className="block text-xs text-amber-700 hover:underline">
                      {t.phone}
                    </a>
                  )}
                  {t.city && <span className="block text-xs text-zinc-500">{`${t.city}/${t.state}`}</span>}
                </td>
                <td className="order-1 whitespace-nowrap md:px-4 md:py-2.5">
                  <LastOrder tenant={t} />
                </td>
                <td className="order-1 whitespace-nowrap md:px-4 md:py-2.5">
                  <button type="button" className="block text-left font-medium hover:underline" onClick={() => setBillingOf(t)} title="Alterar a mensalidade">
                    {brl(t.billing.totalCents)}
                  </button>
                  {t.billing.stores > 1 && <span className="block text-xs text-zinc-500">{`${t.billing.stores} × ${brl(t.billing.priceCents)}`}</span>}
                  {t.resellerId && <span className="block text-xs text-zinc-500">{admin ? `Sua parte ${brl(t.billing.platformCents)}` : `Você fica com ${brl(t.billing.resellerCents)}`}</span>}
                  {t.billing.belowMin && <span className="block text-xs text-red-600">Abaixo do mínimo</span>}
                </td>
                <td className="hidden xl:table-cell xl:px-4 xl:py-2.5">{new Date(t.createdAt).toLocaleDateString('pt-BR')}</td>
                <td className="text-right md:px-4 md:py-2.5 md:text-center">
                  <Switch label={t.isActive ? 'Desativar cliente' : 'Reativar cliente'} checked={t.isActive} onChange={(v) => toggle(t, v)} />
                </td>
                <td className="order-2 col-span-2 md:px-4 md:py-2.5 md:text-right">
                  <span className="flex flex-wrap gap-1 md:flex-nowrap md:justify-end">
                    <Button variant="ghost" className="whitespace-nowrap py-1 text-xs" onClick={() => support(t)}>
                      Acessar painel
                    </Button>
                    {admin && (
                      <Button variant="ghost" className="whitespace-nowrap py-1 text-xs" onClick={() => setIntegrationsOf(t)}>
                        Integrações e recursos
                      </Button>
                    )}
                    <RowMenu
                      items={[
                        { label: 'Mensalidade', onClick: () => setBillingOf(t) },
                        { label: 'Redefinir senha', onClick: () => resetPassword(t) },
                        { label: 'Alterar login', onClick: () => setLoginOf(t) },
                        ...(admin ? [{ label: 'Endereço do site', onClick: () => setDomainOf(t) }] : []),
                      ]}
                    />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {billingOf && (
        <BillingModal
          tenant={billingOf}
          onClose={() => setBillingOf(null)}
          onSaved={() => {
            setBillingOf(null);
            onChanged();
          }}
        />
      )}
      {loginOf && <OwnerLoginModal tenant={loginOf} onClose={() => setLoginOf(null)} />}
      {integrationsOf && <IntegrationsModal tenant={integrationsOf} onClose={() => setIntegrationsOf(null)} />}
      {domainOf && (
        <DomainModal
          tenant={domainOf}
          onClose={() => setDomainOf(null)}
          onSaved={() => {
            setDomainOf(null);
            onChanged();
          }}
        />
      )}
      {newPassword && <NewPasswordModal data={newPassword.data} phone={newPassword.phone} onClose={() => setNewPassword(null)} />}
    </div>
  );
}
