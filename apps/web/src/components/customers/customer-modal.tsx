'use client';

import { MessageCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { OrderDetailModal } from '@/components/orders/order-detail';
import { Alert, Badge, Button, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL } from '@/lib/api';
import { when } from '@/lib/cash';
import { KIND_LABEL, chargeLabel, type CustomerAccount, type CustomerKind, type TabOrder } from '@/lib/customers';
import type { Courier } from '@/lib/deliveries';
import { PAYMENT_LABEL, STATUS_LABEL, formatPhone } from '@/lib/orders';
import { whatsappLink } from '@/lib/whatsapp';
import { ChargeTabModal } from './charge-tab';
import { CustomerPoints } from './customer-points';
import { ReceiveTabModal, TabPaymentList } from './receive-tab';

const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/** Ficha do cliente: cadastro, conta de fiado, endereços e pedidos na loja. */
export function CustomerModal({ storeId, storeName, id, onClose, onChanged }: { storeId: string; storeName: string; id: string; onClose: () => void; onChanged: () => void }) {
  const [c, setC] = useState<CustomerAccount | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [editing, setEditing] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [charging, setCharging] = useState(false);
  const [order, setOrder] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api<CustomerAccount>(`/stores/${storeId}/customers/${id}/account`)
        .then(setC)
        .catch((e) => setError(e.message)),
    [storeId, id],
  );
  useEffect(() => {
    load();
  }, [load]);
  function changed() {
    load();
    onChanged();
  }

  async function removeCharge(o: TabOrder) {
    if (!confirm(`Apagar ${chargeLabel(o)} de ${formatBRL(o.totalCents)}?${o.kind === 'advance' ? ' Se saiu da gaveta, a sangria também é apagada.' : ''}`)) return;
    try {
      await api(`/stores/${storeId}/tabs/charges/${o.id}`, { method: 'DELETE', notify: 'Lançamento apagado' });
      setError('');
      changed();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // uma janela por vez: o Esc fecha só a que está na frente
  if (c && editing)
    return (
      <CustomerForm
        customer={c}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          changed();
        }}
        onRemoved={() => {
          onChanged();
          onClose();
        }}
      />
    );
  if (c && receiving)
    return (
      <ReceiveTabModal
        storeId={storeId}
        person={{ customerId: c.id, name: c.name, kind: c.kind }}
        orders={c.tab.orders}
        onClose={() => setReceiving(false)}
        onDone={(msg) => {
          setReceiving(false);
          setDone(msg);
          changed();
        }}
      />
    );
  if (c && charging)
    return (
      <ChargeTabModal
        storeId={storeId}
        person={{ id: c.id, name: c.name, tabLimitCents: c.tabLimitCents, openCents: c.tab.openCents }}
        onClose={() => setCharging(false)}
        onDone={(msg) => {
          setCharging(false);
          setDone(msg);
          changed();
        }}
      />
    );
  if (order) return <OrderDetailModal orderId={order} storeName={storeName} onClose={() => setOrder(null)} onChanged={changed} fromHistory />;

  const link = c && whatsappLink(c.phone);
  return (
    <Modal
      title={c?.name ?? 'Cliente'}
      onClose={onClose}
      wide
      footer={
        c && (
          <>
            <Button variant="ghost" onClick={() => setEditing(true)}>
              Editar cadastro
            </Button>
            <Button variant="ghost" onClick={() => setCharging(true)}>
              Lançar na conta
            </Button>
            {c.tab.openCents > 0 && <Button onClick={() => setReceiving(true)}>Receber fiado</Button>}
          </>
        )
      }
    >
      <div className="flex flex-col gap-5 text-sm">
        <Alert>{error}</Alert>
        {done && <Alert kind="success">{done}</Alert>}
        {!c && !error && <p className="text-zinc-500">Carregando…</p>}
        {c && (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-zinc-700">
              <Badge>{KIND_LABEL[c.kind]}</Badge>
              <span>{c.phone ? formatPhone(c.phone) : 'Sem telefone'}</span>
              {link && (
                <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-emerald-700 underline-offset-2 hover:underline">
                  <MessageCircle aria-hidden className="h-4 w-4" strokeWidth={1.75} />
                  Abrir WhatsApp
                </a>
              )}
              {c.courierName && <span>Acerto de entregas: {c.courierName}</span>}
            </div>
            {c.notes && <p className="whitespace-pre-line rounded-lg bg-amber-50 px-3 py-2 text-amber-950">{c.notes}</p>}

            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Fiado em aberto" value={formatBRL(c.tab.openCents)} hint={c.tabLimitCents != null ? `limite ${formatBRL(c.tabLimitCents)}` : 'sem limite'} strong={c.tab.openCents > 0} />
              <Stat label="Pedidos" value={String(c.stats.orders)} hint={c.stats.cancelled ? `${c.stats.cancelled} cancelado(s)` : undefined} />
              <Stat label="Total comprado" value={formatBRL(c.stats.spentCents)} hint={c.stats.orders ? `média ${formatBRL(Math.round(c.stats.spentCents / c.stats.orders))}` : undefined} />
              <Stat label="Último pedido" value={c.stats.lastOrderAt ? day(c.stats.lastOrderAt) : 'Nenhum'} hint={c.stats.firstOrderAt ? `cliente desde ${day(c.stats.firstOrderAt)}` : undefined} />
            </dl>

            <CustomerPoints customerId={c.id} />

            {c.tab.orders.length > 0 && (
              <section>
                <h3 className="mb-1 font-semibold">Fiado em aberto</h3>
                <ul className="divide-y divide-zinc-100">
                  {c.tab.orders.map((o) => (
                    <li key={o.id} className="flex items-baseline gap-3 py-1.5">
                      {o.type === 'order' ? (
                        <button className="font-medium underline-offset-2 hover:underline" onClick={() => setOrder(o.id)}>
                          #{o.number}
                        </button>
                      ) : (
                        <span className="min-w-0 break-words font-medium">{chargeLabel(o)}</span>
                      )}
                      <span className="flex-1 text-zinc-500">{o.type === 'order' ? when(o.placedAt) : day(o.placedAt)}</span>
                      {o.type === 'charge' && o.openCents === o.totalCents && (
                        <button className="text-xs text-red-700 underline-offset-2 hover:underline" aria-label={`Apagar ${chargeLabel(o)}`} onClick={() => removeCharge(o)}>
                          Apagar
                        </button>
                      )}
                      {o.openCents < o.totalCents && <span className="text-xs text-zinc-500">pagou {formatBRL(o.totalCents - o.openCents)}</span>}
                      <span className="tabular-nums">{formatBRL(o.openCents)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {c.tab.payments.length > 0 && (
              <section>
                <h3 className="mb-1 font-semibold">Fiado já pago</h3>
                <TabPaymentList storeId={storeId} list={c.tab.payments} onUndone={changed} />
              </section>
            )}

            {c.addresses.length > 0 && (
              <section>
                <h3 className="mb-1 font-semibold">Endereços usados</h3>
                <ul className="flex flex-col gap-1 text-zinc-700">
                  {c.addresses.map((a, i) => (
                    <li key={i}>
                      {[a.street, a.number].filter(Boolean).join(', ')}
                      {a.complement ? `, ${a.complement}` : ''}
                      {a.neighborhood ? ` · ${a.neighborhood}` : ''}
                      {a.reference ? <span className="text-zinc-500"> ({a.reference})</span> : null}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <h3 className="mb-1 font-semibold">{c.orders.length >= 30 ? 'Últimos 30 pedidos' : 'Pedidos'}</h3>
              {c.orders.length === 0 ? (
                <p className="text-zinc-600">Ainda não pediu nesta loja.</p>
              ) : (
                <ul className="divide-y divide-zinc-100">
                  {c.orders.map((o) => (
                    <li key={o.id} className="flex items-baseline gap-3 py-1.5">
                      <button className="font-medium underline-offset-2 hover:underline" onClick={() => setOrder(o.id)}>
                        #{o.number}
                      </button>
                      <span className="min-w-0 flex-1 text-zinc-500">
                        {when(o.placedAt)} · {STATUS_LABEL[o.status]}
                        {o.paymentMethod ? ` · ${PAYMENT_LABEL[o.paymentMethod]}` : ''}
                        {o.paymentMethod === 'tab' && o.isPaid ? ' (pago)' : ''}
                      </span>
                      <span className={`tabular-nums ${o.status === 'cancelled' ? 'text-zinc-500 line-through' : ''}`}>{formatBRL(o.totalCents)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </Modal>
  );
}

function Stat({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ring-1 ${strong ? 'bg-amber-50 ring-amber-200' : 'ring-zinc-200'}`}>
      <dt className="text-xs text-zinc-600">{label}</dt>
      <dd className="mt-0.5 text-base font-semibold tabular-nums">{value}</dd>
      {hint && <dd className="text-xs text-zinc-500">{hint}</dd>}
    </div>
  );
}

/** Cadastro: cliente, funcionário ou entregador. */
export function CustomerForm({
  customer,
  onClose,
  onSaved,
  onRemoved,
}: {
  customer?: CustomerAccount;
  onClose: () => void;
  onSaved: (id: string) => void;
  onRemoved?: () => void;
}) {
  const [name, setName] = useState(customer?.name ?? '');
  const [phone, setPhone] = useState(formatPhone(customer?.phone ?? ''));
  const [kind, setKind] = useState<CustomerKind>(customer?.kind ?? 'customer');
  const [courierId, setCourierId] = useState(customer?.courierId ?? '');
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [limit, setLimit] = useState(customer?.tabLimitCents != null ? centsToInput(customer.tabLimitCents) : '');
  const [notes, setNotes] = useState(customer?.notes ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Courier[]>('/couriers')
      .then((l) => setCouriers(l.filter((c) => c.isActive || c.id === customer?.courierId)))
      .catch(() => {});
  }, [customer?.courierId]);

  async function save() {
    if (name.trim().length < 2) return setError('Informe o nome');
    setBusy(true);
    setError('');
    try {
      const r = await api<{ id: string }>(customer ? `/customers/${customer.id}` : '/customers', {
        method: customer ? 'PATCH' : 'POST',
        json: {
          name: name.trim(),
          phone: phone.trim() || null,
          kind,
          courierId: kind === 'courier' && courierId ? courierId : null,
          tabLimitCents: limit.trim() ? parseBRL(limit) : null,
          notes: notes.trim() || null,
        },
      });
      onSaved(r.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function remove() {
    if (!customer || !confirm(`Excluir o cadastro de ${customer.name}?`)) return;
    try {
      await api(`/customers/${customer.id}`, { method: 'DELETE' });
      onRemoved?.();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Modal
      title={customer ? 'Editar cadastro' : 'Novo cadastro'}
      onClose={onClose}
      footer={
        <>
          {customer && customer.stats.orders + customer.stats.cancelled === 0 && (
            <Button variant="danger" className="mr-auto" onClick={remove}>
              Excluir
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Esta pessoa é">
          <Select value={kind} onChange={(e) => setKind(e.target.value as CustomerKind)}>
            {(Object.keys(KIND_LABEL) as CustomerKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </Select>
        </Field>
        {kind === 'courier' && (
          <Field label="Entregador cadastrado" hint="Ligado ao entregador, o fiado pode ser descontado das entregas em Entregadores → Acerto.">
            <Select
              value={courierId}
              onChange={(e) => {
                setCourierId(e.target.value);
                const k = couriers.find((x) => x.id === e.target.value);
                if (k && !name.trim()) setName(k.name);
                if (k && !phone.trim()) setPhone(formatPhone(k.phone));
              }}
            >
              <option value="">Não ligar</option>
              {couriers.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
          </Field>
          <Field label="WhatsApp (opcional)">
            <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(11) 90000-0000" />
          </Field>
        </div>
        <Field label="Limite de fiado (R$)" hint="Vazio: sem limite. Zero: não vende fiado para esta pessoa.">
          <Input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="sem limite" />
        </Field>
        <Field label="Observação (opcional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="ex.: desconta na folha do dia 5" />
        </Field>
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}
