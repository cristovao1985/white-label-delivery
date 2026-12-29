'use client';

import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Modal, Select, Switch } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL, type StoreSummary } from '@/lib/api';
import type { CouponType } from '@/lib/coupons';
import { useStoreScope } from '@/lib/permissions';
import { LoyaltySettings } from './loyalty-settings';
import { PointsSettings } from './points-settings';

export interface Coupon {
  id: string;
  code: string;
  description: string | null;
  type: CouponType;
  value: number;
  maxDiscountCents: number | null;
  minOrderCents: number;
  startsAt: string | null;
  endsAt: string | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  firstOrderOnly: boolean;
  storeIds: string[] | null;
  isPublic: boolean;
  isActive: boolean;
  summary: string;
  uses: number;
  discountCents: number;
  revenueCents: number;
  customers: number;
}

const TYPE_LABEL: Record<CouponType, string> = { percent: 'Percentual (%)', fixed: 'Valor fixo (R$)', free_delivery: 'Frete grátis' };

/** Situação do cupom agora. */
function status(c: Coupon): { label: string; tone: 'emerald' | 'zinc' | 'amber' | 'red' } {
  const now = Date.now();
  if (!c.isActive) return { label: 'Desativado', tone: 'zinc' };
  if (c.endsAt && new Date(c.endsAt).getTime() <= now) return { label: 'Expirado', tone: 'zinc' };
  if (c.usageLimit && c.uses >= c.usageLimit) return { label: 'Esgotado', tone: 'red' };
  if (c.startsAt && new Date(c.startsAt).getTime() > now) return { label: 'Agendado', tone: 'amber' };
  return { label: 'Ativo', tone: 'emerald' };
}

const dateBR = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
/** ISO → valor de <input type="datetime-local"> no fuso do navegador */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

const TABS = [
  ['coupons', 'Cupons', 'O cliente digita o código ao finalizar o pedido no catálogo. O desconto é conferido pelo sistema.'],
  ['points', 'Pontos', 'O cliente junta pontos a cada compra e troca por prêmios que você escolhe.'],
  ['stamps', 'Selos', 'A cada tantos pedidos, o cliente ganha um desconto.'],
] as const;

export function CouponsView() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('coupons');
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [editing, setEditing] = useState<Coupon | 'new' | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  // gerente que cuida só de algumas lojas: cupom de todas as lojas (ou de outras) fica só para ver
  const scope = useStoreScope();
  const editable = (c: Coupon) => !scope || (!!c.storeIds?.length && c.storeIds.every((id) => scope.includes(id)));

  useEffect(() => {
    let alive = true;
    Promise.all([api<Coupon[]>('/coupons'), api<StoreSummary[]>('/stores')])
      .then(([c, s]) => {
        if (!alive) return;
        setCoupons(c);
        setStores(s.filter((x) => x.isActive));
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [version]);

  async function toggle(c: Coupon, isActive: boolean) {
    setError('');
    try {
      await api(`/coupons/${c.id}`, { method: 'PATCH', json: { isActive } });
      setVersion((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const storeName = (id: string) => stores.find((s) => s.id === id)?.name ?? (scope ? 'outra loja' : 'loja removida');

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-xl font-semibold md:text-2xl">Cupons e fidelidade</h1>
          <p className="text-sm text-zinc-500">{TABS.find(([id]) => id === tab)![2]}</p>
        </div>
        {tab === 'coupons' && (
          <Button className="ml-auto" onClick={() => setEditing('new')}>
            + Novo cupom
          </Button>
        )}
      </header>

      <div className="flex w-fit gap-1 rounded-full bg-white p-1 ring-1 ring-zinc-200">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-full px-4 py-1 text-sm ${tab === id ? 'bg-selected text-selected-contrast' : 'text-zinc-600 hover:bg-zinc-100'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'points' && <PointsSettings stores={stores} />}
      {tab === 'stamps' && <LoyaltySettings />}

      {error && <Alert>{error}</Alert>}
      {tab === 'coupons' && !coupons && !error && <p className="text-zinc-500">Carregando…</p>}
      {tab === 'coupons' && coupons?.length === 0 && (
        <Card>
          <div className="flex flex-col items-start gap-2 py-4 text-sm text-zinc-600">
            <p className="font-medium text-zinc-900">Nenhum cupom ainda.</p>
            <p>Ideias para começar: R$ 10 no primeiro pedido, frete grátis acima de R$ 60, ou um código para divulgar no saco dos pedidos do iFood e trazer o cliente para o seu site.</p>
            <Button className="mt-2" onClick={() => setEditing('new')}>
              Criar o primeiro cupom
            </Button>
          </div>
        </Card>
      )}

      <div className="flex flex-col gap-3">
        {tab === 'coupons' && coupons?.map((c) => {
          const st = status(c);
          return (
            <article key={c.id} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-zinc-200">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1">
                  <h3 className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-dashed border-zinc-400 px-2 py-0.5 font-mono text-base font-semibold">{c.code}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                    {c.isPublic && <Badge tone="brand">Aparece no catálogo</Badge>}
                  </h3>
                  <p className="mt-1 text-sm">{c.summary}</p>
                  {c.description && <p className="text-sm text-zinc-500">“{c.description}”</p>}
                  <p className="mt-1 text-xs text-zinc-500">
                    {[
                      c.usageLimit ? `${c.uses}/${c.usageLimit} usos` : `${c.uses} uso(s)`,
                      c.perCustomerLimit ? `${c.perCustomerLimit}× por cliente` : 'sem limite por cliente',
                      c.startsAt ? `de ${dateBR(c.startsAt)}` : null,
                      c.endsAt ? `até ${dateBR(c.endsAt)}` : 'sem data de fim',
                      c.storeIds?.length ? c.storeIds.map(storeName).join(', ') : 'todas as lojas',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {!editable(c) ? (
                  <span className="text-xs text-zinc-500" title="Vale em lojas que você não cuida: quem altera é o dono">
                    Só o dono altera
                  </span>
                ) : (
                <div className="flex items-center gap-2">
                  <Switch label={c.isActive ? 'Desativar cupom' : 'Ativar cupom'} checked={c.isActive} onChange={(v) => toggle(c, v)} />
                  <Button variant="ghost" className="py-1 text-xs" onClick={() => setEditing(c)}>
                    Editar
                  </Button>
                </div>
                )}
              </div>
              {c.uses > 0 && (
                <dl className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-zinc-50 p-3 text-center text-sm">
                  <div>
                    <dt className="text-xs text-zinc-500">Pedidos</dt>
                    <dd className="font-semibold tabular-nums">
                      {c.uses} <span className="text-xs font-normal text-zinc-500">({c.customers} cliente{c.customers === 1 ? '' : 's'})</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-zinc-500">Desconto dado</dt>
                    <dd className="font-semibold tabular-nums">{formatBRL(c.discountCents)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-zinc-500">Faturamento</dt>
                    <dd className="font-semibold tabular-nums">{formatBRL(c.revenueCents)}</dd>
                  </div>
                </dl>
              )}
            </article>
          );
        })}
      </div>

      {editing && (
        <CouponModal
          coupon={editing === 'new' ? null : editing}
          stores={stores}
          restricted={!!scope}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

function CouponModal({
  coupon,
  stores,
  restricted,
  onClose,
  onSaved,
}: {
  coupon: Coupon | null;
  stores: StoreSummary[];
  /** cuida só de algumas lojas: o cupom vale só nelas */
  restricted: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState(() => ({
    code: coupon?.code ?? '',
    description: coupon?.description ?? '',
    type: coupon?.type ?? ('percent' as CouponType),
    percent: coupon?.type === 'percent' ? String(coupon.value) : '10',
    fixed: coupon?.type === 'fixed' ? centsToInput(coupon.value) : '',
    maxDiscount: coupon?.maxDiscountCents ? centsToInput(coupon.maxDiscountCents) : '',
    minOrder: coupon?.minOrderCents ? centsToInput(coupon.minOrderCents) : '',
    startsAt: toLocalInput(coupon?.startsAt ?? null),
    endsAt: toLocalInput(coupon?.endsAt ?? null),
    usageLimit: coupon?.usageLimit ? String(coupon.usageLimit) : '',
    perCustomerLimit: coupon ? (coupon.perCustomerLimit ? String(coupon.perCustomerLimit) : '') : '1',
    firstOrderOnly: coupon?.firstOrderOnly ?? false,
    allStores: !restricted && !coupon?.storeIds?.length,
    storeIds: coupon?.storeIds ?? (restricted ? stores.map((s) => s.id) : []),
    isPublic: coupon?.isPublic ?? false,
    isActive: coupon?.isActive ?? true,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const int = (s: string) => (s.trim() ? Math.max(1, Math.floor(Number(s))) : null);

  async function save() {
    setError('');
    if (!f.allStores && !f.storeIds.length) return setError('Escolha pelo menos uma loja');
    const body = {
      code: f.code,
      description: f.description.trim() || null,
      type: f.type,
      value: f.type === 'percent' ? Number(f.percent) : f.type === 'fixed' ? parseBRL(f.fixed) : 0,
      maxDiscountCents: f.type === 'percent' && f.maxDiscount.trim() ? parseBRL(f.maxDiscount) : null,
      minOrderCents: f.minOrder.trim() ? parseBRL(f.minOrder) : 0,
      startsAt: f.startsAt ? new Date(f.startsAt).toISOString() : null,
      endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : null,
      usageLimit: int(f.usageLimit),
      perCustomerLimit: int(f.perCustomerLimit),
      firstOrderOnly: f.firstOrderOnly,
      storeIds: f.allStores ? null : f.storeIds,
      isPublic: f.isPublic,
      isActive: f.isActive,
    };
    setSaving(true);
    try {
      if (coupon) await api(`/coupons/${coupon.id}`, { method: 'PATCH', json: body });
      else await api('/coupons', { method: 'POST', json: body });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  async function remove() {
    if (!coupon || !confirm(`Excluir o cupom ${coupon.code}?`)) return;
    try {
      await api(`/coupons/${coupon.id}`, { method: 'DELETE' });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // teto sugerido para percentual sem teto: evita desconto enorme em pedido grande
  const noCap = f.type === 'percent' && !f.maxDiscount.trim() && Number(f.percent) >= 15;

  return (
    <Modal
      title={coupon ? `Editar cupom ${coupon.code}` : 'Novo cupom'}
      wide
      onClose={onClose}
      footer={
        <>
          {coupon && coupon.uses === 0 && (
            <Button variant="danger" className="mr-auto" onClick={remove}>
              Excluir
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving || !f.code.trim()}>
            {saving ? 'Salvando…' : 'Salvar cupom'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Código" hint="Letras e números, sem espaço. Ex.: PRIMEIRA10">
            <Input
              value={f.code}
              onChange={(e) => set('code', e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
              maxLength={30}
              className="font-mono uppercase"
              autoFocus={!coupon}
            />
          </Field>
          <Field label="Texto para o cliente (opcional)" hint="Aparece junto do cupom. Ex.: 10% no seu primeiro pedido">
            <Input value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={140} />
          </Field>
        </div>

        <fieldset className="grid gap-4 sm:grid-cols-3">
          <Field label="Tipo de desconto">
            <Select value={f.type} onChange={(e) => set('type', e.target.value as CouponType)}>
              {(Object.keys(TYPE_LABEL) as CouponType[]).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          </Field>
          {f.type === 'percent' && (
            <>
              <Field label="Percentual">
                <Input type="number" min={1} max={100} value={f.percent} onChange={(e) => set('percent', e.target.value)} />
              </Field>
              <Field label="Desconto máximo (R$)" hint="Vazio = sem teto">
                <Input inputMode="decimal" value={f.maxDiscount} onChange={(e) => set('maxDiscount', e.target.value)} placeholder="ex.: 15,00" />
              </Field>
            </>
          )}
          {f.type === 'fixed' && (
            <Field label="Valor do desconto (R$)">
              <Input inputMode="decimal" value={f.fixed} onChange={(e) => set('fixed', e.target.value)} placeholder="ex.: 10,00" />
            </Field>
          )}
          {f.type === 'free_delivery' && <p className="self-end pb-2 text-sm text-zinc-500 sm:col-span-2">Zera a taxa de entrega. O que o entregador recebe não muda.</p>}
        </fieldset>
        {noCap && <p className="-mt-3 text-xs text-amber-700">Dica: com {f.percent}% sem teto, um pedido de R$ 300 ganharia {formatBRL(Number(f.percent) * 300)} de desconto.</p>}

        <fieldset className="grid gap-4 sm:grid-cols-3">
          <Field label="Pedido mínimo (R$)" hint="Vazio = sem mínimo">
            <Input inputMode="decimal" value={f.minOrder} onChange={(e) => set('minOrder', e.target.value)} placeholder="ex.: 50,00" />
          </Field>
          <Field label="Começa em" hint="Vazio = já vale">
            <Input type="datetime-local" value={f.startsAt} onChange={(e) => set('startsAt', e.target.value)} />
          </Field>
          <Field label="Termina em" hint="Vazio = sem data de fim">
            <Input type="datetime-local" value={f.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
          </Field>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-3">
          <Field label="Limite total de usos" hint="Vazio = sem limite">
            <Input type="number" min={1} value={f.usageLimit} onChange={(e) => set('usageLimit', e.target.value)} placeholder="ex.: 100" />
          </Field>
          <Field label="Usos por cliente" hint="Conta pelo telefone. Vazio = sem limite">
            <Input type="number" min={1} value={f.perCustomerLimit} onChange={(e) => set('perCustomerLimit', e.target.value)} />
          </Field>
          <div className="flex items-end pb-2">
            <Checkbox label="Só no primeiro pedido do cliente" checked={f.firstOrderOnly} onChange={(e) => set('firstOrderOnly', e.target.checked)} />
          </div>
        </fieldset>

        {stores.length > 1 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium text-zinc-700">Lojas</legend>
            {!restricted && <Checkbox label="Vale em todas as lojas" checked={f.allStores} onChange={(e) => set('allStores', e.target.checked)} />}
            {!f.allStores && (
              <div className={`flex flex-wrap gap-x-5 gap-y-2 ${restricted ? '' : 'pl-6'}`}>
                {stores.map((s) => (
                  <Checkbox
                    key={s.id}
                    label={s.name}
                    checked={f.storeIds.includes(s.id)}
                    onChange={(e) => set('storeIds', e.target.checked ? [...f.storeIds, s.id] : f.storeIds.filter((x) => x !== s.id))}
                  />
                ))}
              </div>
            )}
          </fieldset>
        )}

        <div className="flex flex-col gap-2 rounded-lg bg-zinc-50 p-3">
          <Checkbox label="Mostrar no catálogo (cupom público)" checked={f.isPublic} onChange={(e) => set('isPublic', e.target.checked)} />
          <p className="pl-6 text-xs text-zinc-500">Desmarcado, só quem receber o código (Instagram, WhatsApp, panfleto) consegue usar.</p>
          <Checkbox label="Ativo" checked={f.isActive} onChange={(e) => set('isActive', e.target.checked)} />
        </div>

        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  );
}
