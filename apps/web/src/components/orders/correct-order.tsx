'use client';

import { useState } from 'react';
import { Alert, Button, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import { parseMoney } from '@/lib/menu-sheet';
import { PAYMENT_LABEL, STATUS_LABEL, formatPhone, partsText, type OrderChange, type OrderDetail, type PaymentPart } from '@/lib/orders';

const toField = (cents: number) => (cents ? (cents / 100).toFixed(2).replace('.', ',') : '');
/** "12,50" → 1250; vazio → 0; texto que não é valor → null */
const toCents = (v: string) => {
  const n = parseMoney(v);
  return n === undefined ? 0 : n;
};

/** Corrigir pedido concluído: continua concluído, com os itens e preços da época. */
export function CorrectOrderModal({ order, onSaved, onClose }: { order: OrderDetail; onSaved: (o: OrderDetail) => void; onClose: () => void }) {
  const [name, setName] = useState(order.customerName);
  const [phone, setPhone] = useState(formatPhone(order.customerPhone));
  const [method, setMethod] = useState<string>(order.paymentMethod ?? '');
  const [fee, setFee] = useState(toField(order.deliveryFeeCents));
  const [discount, setDiscount] = useState(toField(order.discountCents));
  const [extra, setExtra] = useState(toField(order.extraFeeCents ?? 0));
  const [notes, setNotes] = useState(order.notes ?? '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const locked = !!order.fromPlatform;
  const feeCents = toCents(fee);
  const discountCents = toCents(discount);
  const extraCents = toCents(extra);
  const total =
    feeCents === null || discountCents === null || extraCents === null
      ? null
      : order.totalCents + (feeCents - order.deliveryFeeCents) + (extraCents - (order.extraFeeCents ?? 0)) - (discountCents - order.discountCents);

  async function save() {
    if (total === null) return setError('Confira os valores: use números, como 12,50');
    setBusy(true);
    setError('');
    try {
      onSaved(
        await api<OrderDetail>(`/orders/${order.id}/correct`, {
          method: 'PUT',
          notify: 'Pedido corrigido',
          // só o que mudou
          json: {
            reason,
            ...(name.trim() !== order.customerName ? { customerName: name } : {}),
            ...(phone !== formatPhone(order.customerPhone) ? { customerPhone: phone } : {}),
            ...(method && method !== order.paymentMethod ? { paymentMethod: method } : {}),
            ...(feeCents !== order.deliveryFeeCents ? { deliveryFeeCents: feeCents } : {}),
            ...(discountCents !== order.discountCents ? { discountCents } : {}),
            ...(extraCents !== (order.extraFeeCents ?? 0) ? { extraFeeCents: extraCents } : {}),
            ...(notes.trim() !== (order.notes ?? '') ? { notes } : {}),
          },
        }),
      );
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Corrigir pedido #${order.number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Voltar
          </Button>
          <Button disabled={busy || reason.trim().length < 3} onClick={save}>
            {busy ? 'Salvando…' : 'Salvar correção'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-zinc-600">O pedido continua concluído e o cliente não é avisado. Para trocar itens, use Reabrir.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Cliente">
            <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Telefone">
            <Input value={phone} inputMode="tel" maxLength={20} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Forma de pagamento">
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {!method && <option value="">Escolha…</option>}
              {Object.entries(PAYMENT_LABEL).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          {!locked && (
            <>
              {order.type === 'delivery' && (
                <Field label="Taxa de entrega (R$)">
                  <Input value={fee} inputMode="decimal" placeholder="0,00" onChange={(e) => setFee(e.target.value)} />
                </Field>
              )}
              <Field label="Desconto (R$)">
                <Input value={discount} inputMode="decimal" placeholder="0,00" onChange={(e) => setDiscount(e.target.value)} />
              </Field>
              <Field label="Taxa extra (R$)">
                <Input value={extra} inputMode="decimal" placeholder="0,00" onChange={(e) => setExtra(e.target.value)} />
              </Field>
            </>
          )}
        </div>
        {locked && <p className="text-sm text-zinc-600">Os valores vieram da plataforma e não mudam aqui.</p>}
        <Field label="Observação do pedido">
          <Textarea value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <p className="flex justify-between rounded-lg bg-zinc-50 px-3 py-2 text-sm">
          <span className="text-zinc-600">{total !== null && total !== order.totalCents ? `Total (era ${formatBRL(order.totalCents)})` : 'Total'}</span>
          <strong className="tabular-nums">{total === null ? 'confira os valores' : formatBRL(total)}</strong>
        </p>
        <ReasonField value={reason} onChange={setReason} placeholder="Ex.: pagou no Pix, foi lançado como dinheiro" />
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}

/** Concluído ou cancelado volta para o quadro de pedidos. */
export function ReopenOrderModal({ order, onSaved, onClose }: { order: OrderDetail; onSaved: (o: OrderDetail) => void; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cancelled = order.status === 'cancelled';

  async function save() {
    setBusy(true);
    setError('');
    try {
      onSaved(await api<OrderDetail>(`/orders/${order.id}/reopen`, { method: 'POST', json: { reason }, notify: 'Pedido reaberto' }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Reabrir pedido #${order.number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Voltar
          </Button>
          <Button disabled={busy || reason.trim().length < 3} onClick={save}>
            {busy ? 'Reabrindo…' : 'Reabrir pedido'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-zinc-600">
          {cancelled
            ? 'O pedido volta para o quadro, na etapa em que estava, e entra de novo no faturamento do dia em que foi feito.'
            : 'O pedido volta para a etapa Entrega no quadro. Lá dá para trocar itens em Editar, que usa os preços de hoje do cardápio. Depois, conclua de novo.'}
        </p>
        <ReasonField value={reason} onChange={setReason} placeholder={cancelled ? 'Ex.: cancelado por engano' : 'Ex.: faltou lançar um item'} />
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}

function ReasonField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <Field label="Motivo" hint="Fica registrado com o seu nome. Se o caixa do pedido já fechou, ele é recalculado.">
      <Input value={value} maxLength={300} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

const FIELD: Record<string, string> = {
  status: 'Status',
  totalCents: 'Total',
  paymentMethod: 'Pagamento',
  paymentParts: 'Divisão do pagamento',
  customerName: 'Cliente',
  customerPhone: 'Telefone',
  notes: 'Observação',
  discountCents: 'Desconto',
  deliveryFeeCents: 'Taxa de entrega',
  extraFeeCents: 'Taxa extra',
};

function show(key: string, v: unknown) {
  if (v === null || v === undefined || v === '') return 'vazio';
  if (key.endsWith('Cents')) return formatBRL(Number(v));
  if (key === 'status') return STATUS_LABEL[v as keyof typeof STATUS_LABEL] ?? String(v);
  if (key === 'paymentParts') return Array.isArray(v) ? partsText(v as PaymentPart[]) : String(v);
  if (key === 'paymentMethod') return PAYMENT_LABEL[v as keyof typeof PAYMENT_LABEL] ?? String(v);
  if (key === 'customerPhone') return formatPhone(String(v));
  return String(v);
}

/** "Pagamento: Dinheiro → Pix · Total: R$ 20,00 → R$ 18,00" */
export function ChangeText({ change }: { change: Pick<OrderChange, 'before' | 'after'> }) {
  const keys = Object.keys(FIELD).filter((k) => k in change.after);
  return (
    <>
      {keys.map((k, i) => (
        <span key={k}>
          {i > 0 && ' · '}
          {FIELD[k]}: {show(k, change.before[k])} → <strong className="font-medium">{show(k, change.after[k])}</strong>
        </span>
      ))}
    </>
  );
}
