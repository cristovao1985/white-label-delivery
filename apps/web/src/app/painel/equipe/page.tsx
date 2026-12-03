'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Checkbox, Field, Input, Modal, PasswordInput, Select } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';
import { useBrand } from '@/lib/brand';
import { formatPhone, loginLines, whatsappLink } from '@/lib/whatsapp';

type Role = 'owner' | 'manager' | 'attendant' | 'kitchen';

interface Member {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: Role;
  isActive: boolean;
  allStores: boolean;
  mustChangePassword: boolean;
  storeIds: string[];
  isMe: boolean;
}

const ROLES: { id: Exclude<Role, 'owner'>; label: string; text: string }[] = [
  { id: 'manager', label: 'Gerente', text: 'Tudo das lojas dele (cardápio, cupons, relatórios, entregadores), menos a equipe' },
  { id: 'attendant', label: 'Atendente', text: 'Pedidos (lançar, editar, avançar, cancelar) e chamar entregador' },
  { id: 'kitchen', label: 'Cozinha', text: 'Só vê os pedidos e imprime a comanda de preparo' },
];
const ROLE_LABEL: Record<Role, string> = { owner: 'Dono', manager: 'Gerente', attendant: 'Atendente', kitchen: 'Cozinha' };

/** Senha legível para ditar: sem 0/O/1/l. */
function readablePassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => chars[b % chars.length]).join('');
}

/** Equipe: o dono cria usuários e escolhe as lojas que cada um acessa. */
export default function TeamPage() {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Member | 'new' | null>(null);
  const [access, setAccess] = useState<{ name: string; email: string | null; phone: string | null; password: string; isNew: boolean } | null>(null);

  const reload = useCallback(() => {
    Promise.all([api<Member[]>('/team'), api<StoreSummary[]>('/stores')])
      .then(([m, s]) => {
        setMembers(m);
        setStores(s);
      })
      .catch((e) => setError(e.status === 403 ? 'Só o dono do negócio gerencia a equipe.' : e.message));
  }, []);
  useEffect(() => reload(), [reload]);

  async function toggleActive(m: Member) {
    setError('');
    try {
      await api(`/team/${m.id}`, { method: 'PATCH', json: { isActive: !m.isActive } });
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function newPassword(m: Member) {
    if (!confirm(`Gerar uma senha nova para ${m.name}? A senha atual deixa de valer.`)) return;
    const password = readablePassword();
    try {
      await api(`/team/${m.id}/password`, { method: 'POST', json: { password } });
      setAccess({ name: m.name, email: m.email, phone: m.phone, password, isNew: false });
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const storeName = (id: string) => stores.find((s) => s.id === id)?.name ?? 'loja removida';

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-xl font-semibold md:text-2xl">Equipe</h1>
          <p className="text-sm text-zinc-500">Quem entra no painel e quais lojas cada pessoa pode ver.</p>
        </div>
        {members && (
          <Button className="ml-auto" onClick={() => setEditing('new')}>
            + Adicionar pessoa
          </Button>
        )}
      </header>
      <Alert>{error}</Alert>
      {!members && !error && <p className="text-zinc-500">Carregando…</p>}

      {members && (
        <ul className="flex flex-col gap-2">
          {members.map((m) => (
            <li key={m.id} className={`flex flex-wrap items-center gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-zinc-200 ${m.isActive ? '' : 'opacity-60'}`}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {m.name}
                  {m.isMe && <span className="text-xs text-zinc-500">(você)</span>}
                  <Badge tone={m.role === 'owner' ? 'brand' : 'zinc'}>{ROLE_LABEL[m.role]}</Badge>
                  {!m.isActive && <Badge tone="red">Desativado</Badge>}
                  {m.isActive && m.mustChangePassword && <Badge tone="amber">Ainda não entrou</Badge>}
                </p>
                <p className="truncate text-sm text-zinc-500">{[m.phone && formatPhone(m.phone), m.email].filter(Boolean).join(' · ')}</p>
                <p className="text-sm text-zinc-600">{m.role === 'owner' || m.allStores ? 'Todas as lojas' : m.storeIds.map(storeName).join(', ') || 'Nenhuma loja'}</p>
              </div>
              {m.role !== 'owner' && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" className="px-3 py-1.5 text-sm" onClick={() => setEditing(m)}>
                    Editar
                  </Button>
                  <Button variant="ghost" className="px-3 py-1.5 text-sm" onClick={() => newPassword(m)}>
                    Nova senha
                  </Button>
                  <Button variant="ghost" className="px-3 py-1.5 text-sm" onClick={() => toggleActive(m)}>
                    {m.isActive ? 'Desativar' : 'Reativar'}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {members && members.length === 1 && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          Exemplo: a Maria cuida da Loja 1 e o José da Loja 2. Adicione cada um, marque só a loja dele, e um não vê os pedidos, o cardápio nem os relatórios da loja do outro.
        </p>
      )}

      {editing && (
        <MemberModal
          member={editing === 'new' ? null : editing}
          stores={stores}
          onClose={() => setEditing(null)}
          onSaved={(info) => {
            setEditing(null);
            if (info) setAccess(info);
            reload();
          }}
        />
      )}
      {access && <AccessModal info={access} onClose={() => setAccess(null)} />}
    </div>
  );
}

function MemberModal({
  member,
  stores,
  onClose,
  onSaved,
}: {
  member: Member | null;
  stores: StoreSummary[];
  onClose: () => void;
  onSaved: (access?: { name: string; email: string | null; phone: string | null; password: string; isNew: boolean }) => void;
}) {
  const [form, setForm] = useState({
    name: member?.name ?? '',
    phone: member?.phone ? formatPhone(member.phone) : '',
    email: member?.email ?? '',
    role: (member?.role as Exclude<Role, 'owner'>) ?? 'attendant',
    password: '',
    allStores: member ? member.allStores : stores.length <= 1,
    storeIds: member?.storeIds ?? [],
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k: 'name' | 'phone' | 'email' | 'password') => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleStore = (id: string) => setForm((f) => ({ ...f, storeIds: f.storeIds.includes(id) ? f.storeIds.filter((x) => x !== id) : [...f.storeIds, id] }));

  async function save() {
    setError('');
    if (form.name.trim().length < 2) return setError('Informe o nome');
    if (!form.phone.trim() && !form.email.trim()) return setError('Informe o WhatsApp ou o e-mail: é com ele que a pessoa entra no painel');
    if (!member && form.password.length < 8) return setError('A senha de primeiro acesso precisa de pelo menos 8 caracteres');
    if (!form.allStores && !form.storeIds.length) return setError('Escolha pelo menos uma loja');
    setSaving(true);
    try {
      const body = {
        name: form.name,
        phone: form.phone.trim() || (member ? null : undefined),
        email: form.email.trim() || (member ? null : undefined),
        role: form.role,
        allStores: form.allStores,
        storeIds: form.allStores ? [] : form.storeIds,
      };
      if (member) {
        await api(`/team/${member.id}`, { method: 'PATCH', json: body });
        onSaved();
      } else {
        const r = await api<{ email: string | null; phone: string | null }>('/team', { method: 'POST', json: { ...body, password: form.password } });
        onSaved({ name: form.name, email: r.email, phone: r.phone, password: form.password, isNew: true });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={member ? `Editar ${member.name}` : 'Adicionar pessoa'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={saving} onClick={save}>
            {saving ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Nome">
          <Input value={form.name} onChange={set('name')} placeholder="Maria" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="WhatsApp" hint="Serve de login">
            <Input value={form.phone} onChange={set('phone')} inputMode="tel" placeholder="(87) 99999-0000" />
          </Field>
          <Field label="E-mail (opcional)">
            <Input type="email" value={form.email} onChange={set('email')} autoCapitalize="none" />
          </Field>
        </div>
        <Field label="Função">
          <Select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as typeof f.role }))}>
            {ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}: {r.text}
              </option>
            ))}
          </Select>
        </Field>
        {!member && (
          <div className="flex items-end gap-2">
            <Field label="Senha de primeiro acesso" hint="No primeiro login, a pessoa cria a própria senha" className="flex-1">
              <PasswordInput value={form.password} onChange={set('password')} autoComplete="new-password" />
            </Field>
            <Button type="button" variant="ghost" onClick={() => setForm((f) => ({ ...f, password: readablePassword() }))}>
              Gerar
            </Button>
          </div>
        )}
        <fieldset className="flex flex-col gap-2 rounded-lg p-3 ring-1 ring-zinc-200">
          <legend className="px-1 text-sm font-medium text-zinc-700">Lojas que pode acessar</legend>
          <Checkbox label="Todas as lojas (inclusive as que forem criadas depois)" checked={form.allStores} onChange={(e) => setForm((f) => ({ ...f, allStores: e.target.checked }))} />
          {!form.allStores && (
            <div className="flex flex-col gap-1.5 pl-6">
              {stores.map((s) => (
                <Checkbox key={s.id} label={s.name} checked={form.storeIds.includes(s.id)} onChange={() => toggleStore(s.id)} />
              ))}
            </div>
          )}
        </fieldset>
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}

/** Mensagem pronta com o acesso (mostrada uma vez, logo depois de criar ou gerar senha nova). */
function AccessModal({ info, onClose }: { info: { name: string; email: string | null; phone: string | null; password: string; isNew: boolean }; onClose: () => void }) {
  const { branding } = useBrand();
  const [copied, setCopied] = useState(false);
  const message = `Olá, ${info.name.split(' ')[0]}! ${info.isNew ? 'Seu acesso ao painel está pronto.' : 'Sua senha do painel foi redefinida.'}

Acesse: ${window.location.origin}/painel/entrar
Endereço do negócio: ${branding?.slug ?? ''}
${loginLines(info.email, info.phone)}
Senha de primeiro acesso: ${info.password}

No primeiro acesso, o sistema pede para você criar uma senha só sua.`;
  const wa = info.phone ? whatsappLink(info.phone, message) : null;
  return (
    <Modal title="Envie o acesso" onClose={onClose} footer={<Button onClick={onClose}>Concluir</Button>}>
      <div className="flex flex-col gap-3 text-sm">
        <Alert kind="success">A senha só aparece agora: envie para {info.name} antes de fechar.</Alert>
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
