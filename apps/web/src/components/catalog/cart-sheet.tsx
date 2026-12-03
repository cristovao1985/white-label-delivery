'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { formatBRL, optionLabel, parseBRL } from '@/lib/api';
import { savedCustomer, type useCart } from '@/lib/cart';
import { PUBLIC_API_URL, type PublicMenu } from '@/lib/catalog';
import { myOrders, summarize } from '@/lib/my-orders';
import { couponDiscount, couponProblem, type AppliedCoupon } from '@/lib/coupons';
import { CouponField } from './coupon-field';
import { Stepper } from './product-sheet';
import { MyLocationButton, type CustomerLocation, type FoundAddress } from './my-location';
import { Sheet } from './sheet';

type OrderType = 'delivery' | 'pickup' | 'dine_in';
type Payment = 'cash' | 'pix' | 'credit_card' | 'debit_card';

const inputCls = 'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand';

function maskPhone(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function CartSheet({
  menu,
  cart,
  tenantKey,
  base,
  onClose,
}: {
  menu: PublicMenu;
  cart: ReturnType<typeof useCart>;
  tenantKey: string;
  base: string;
  onClose: () => void;
}) {
  const { store, neighborhoods } = menu;
  const router = useRouter();
  const [step, setStep] = useState<'cart' | 'checkout'>('cart');
  const modes = (
    [
      ['delivery', 'Entrega', store.acceptsDelivery],
      ['pickup', 'Retirar na loja', store.acceptsPickup],
      ['dine_in', 'Comer no local', store.acceptsDineIn],
    ] as const
  ).filter(([, , ok]) => ok);

  const [saved] = useState(() => savedCustomer.load());
  const [type, setType] = useState<OrderType>(modes[0]?.[0] ?? 'pickup');
  const [form, setForm] = useState({
    name: saved.name ?? '',
    phone: saved.phone ?? '',
    zipCode: saved.zipCode ?? '',
    street: saved.street ?? '',
    number: saved.number ?? '',
    complement: saved.complement ?? '',
    reference: saved.reference ?? '',
    neighborhoodId: neighborhoods.some((n) => n.id === saved.neighborhoodId) ? saved.neighborhoodId! : '',
    tableLabel: '',
    notes: '',
  });
  const [payment, setPayment] = useState<Payment>('pix');
  const [needsChange, setNeedsChange] = useState(false);
  const [changeFor, setChangeFor] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  const [couponError, setCouponError] = useState('');
  /** GPS do cliente ("estou no endereço de entrega"): só neste pedido, não fica salvo */
  const [location, setLocation] = useState<CustomerLocation | null>(null);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const hood = type === 'delivery' ? neighborhoods.find((n) => n.id === form.neighborhoodId) : undefined;
  const fee = hood?.feeCents ?? 0;
  // cupom: recalculado aqui quando o pedido muda; a API confere de novo ao gravar
  const couponIssue = coupon ? couponProblem(coupon, cart.subtotalCents, fee, type) : null;
  const discount = coupon && !couponIssue ? couponDiscount(coupon, cart.subtotalCents, fee) : 0;
  const total = cart.subtotalCents + fee - discount;
  const minOrder = type === 'delivery' ? (hood?.minOrderCents ?? store.minOrderCents) : store.minOrderCents;
  const belowMin = cart.subtotalCents < minOrder;

  /** Endereço do ponto do GPS: substitui o digitado (o cliente disse que está lá); bairro só se a loja entrega nele */
  function fillFromLocation(a: FoundAddress) {
    const plain = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const match = a.neighborhood ? neighborhoods.find((n) => plain(n.name) === plain(a.neighborhood!)) : undefined;
    setForm((f) => ({
      ...f,
      street: a.street || f.street,
      number: a.number || f.number,
      zipCode: a.zipCode && /^\d{5}-?\d{3}$/.test(a.zipCode) ? a.zipCode : f.zipCode,
      neighborhoodId: match?.id ?? f.neighborhoodId,
    }));
  }

  async function lookupCep() {
    const cep = form.zipCode.replace(/\D/g, '');
    if (cep.length !== 8) return;
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`)
      .then((x) => x.json())
      .catch(() => null);
    if (!r || r.erro) return;
    const match = neighborhoods.find((n) => n.name.toLowerCase() === String(r.bairro).toLowerCase());
    setForm((f) => ({ ...f, street: r.logradouro || f.street, neighborhoodId: match?.id ?? f.neighborhoodId }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (type === 'delivery' && !form.neighborhoodId) return setError('Escolha o seu bairro');
    const changeForCents = payment === 'cash' && needsChange ? parseBRL(changeFor) : undefined;
    if (changeForCents !== undefined && changeForCents <= total) return setError('O troco precisa ser para um valor maior que o total');

    setSending(true);
    try {
      const body = {
        type,
        customer: { name: form.name.trim(), phone: form.phone },
        ...(type === 'delivery'
          ? {
              address: {
                ...(form.zipCode ? { zipCode: form.zipCode } : {}),
                street: form.street,
                number: form.number,
                ...(form.complement ? { complement: form.complement } : {}),
                ...(form.reference ? { reference: form.reference } : {}),
                neighborhoodId: form.neighborhoodId,
                ...(location ? location : {}),
              },
            }
          : {}),
        ...(type === 'dine_in' && form.tableLabel.trim() ? { tableLabel: form.tableLabel.trim() } : {}),
        paymentMethod: payment,
        ...(changeForCents !== undefined ? { changeForCents } : {}),
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
        items: cart.lines.map((l) => ({
          ...(l.pizza ? { pizza: l.pizza } : { productId: l.productId }),
          quantity: l.quantity,
          ...(l.notes.trim() ? { notes: l.notes.trim() } : {}),
          options: l.options.map((o) => ({ optionId: o.optionId, quantity: o.quantity })),
        })),
        ...(coupon && !couponIssue ? { couponCode: coupon.code } : {}),
        expectedTotalCents: total,
      };
      const res = await fetch(`${PUBLIC_API_URL}/public/catalog/${tenantKey}/stores/${store.slug}/orders`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = Array.isArray(data.message) ? data.message.join('\n') : data.message;
        // cupom recusado ao gravar (ex.: este telefone já usou): tira o cupom e explica no campo
        if (data.field === 'coupon') {
          setCoupon(null);
          setCouponError(msg);
          setError(`${msg}. O cupom foi removido: confira o total e envie de novo.`);
          return;
        }
        if (res.status === 409 && data.totalCents) {
          setError(`${msg} Novo total: ${formatBRL(data.totalCents)}. Recarregue a página para ver os preços atualizados.`);
        } else setError(msg ?? 'Não foi possível enviar o pedido. Tente de novo.');
        return;
      }
      savedCustomer.save({
        name: form.name,
        phone: form.phone,
        ...(type === 'delivery'
          ? { zipCode: form.zipCode, street: form.street, number: form.number, complement: form.complement, reference: form.reference, neighborhoodId: form.neighborhoodId }
          : {}),
      });
      // lembra o pedido neste aparelho: dá para voltar ao acompanhamento e pedir de novo
      myOrders.save(tenantKey, {
        id: data.id,
        number: data.number,
        storeSlug: store.slug,
        storeName: store.name,
        placedAt: new Date().toISOString(),
        totalCents: data.totalCents ?? total,
        status: 'placed',
        type,
        summary: summarize(cart.lines.map((l) => ({ quantity: l.quantity, name: l.flavorNames?.length ? `${l.name} (${l.flavorNames.join(', ')})` : l.name }))),
        lines: cart.lines,
      });
      cart.clear();
      router.push(`${base}/pedido/${data.id}?novo=1`);
    } catch {
      setError('Sem conexão. Verifique sua internet e tente de novo.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Sheet onClose={onClose} label="Sacola">
      <header className="border-b border-zinc-100 px-5 py-4 pr-14">
        {step === 'checkout' && (
          <button onClick={() => setStep('cart')} className="mb-1 text-sm text-zinc-500">
            ← Voltar para a sacola
          </button>
        )}
        <h2 className="text-lg font-semibold">{step === 'cart' ? 'Sua sacola' : 'Finalizar pedido'}</h2>
        <p className="text-sm text-zinc-500">{store.name}</p>
      </header>

      {step === 'cart' && (
        <>
          <ul className="divide-y divide-zinc-100">
            {cart.lines.map((l) => (
              <li key={l.key} className="flex gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{l.name}</div>
                  {l.flavorNames?.map((n) => (
                    <div key={n} className="text-sm text-zinc-600">
                      {n}
                    </div>
                  ))}
                  {l.options.map((o) => (
                    <div key={o.optionId} className="text-sm text-zinc-500">
                      {o.quantity > 1 && `${o.quantity}x `}
                      {optionLabel(o)}
                    </div>
                  ))}
                  {l.notes && <div className="text-sm italic text-zinc-500">“{l.notes}”</div>}
                  <div className="mt-1 text-sm font-medium">{formatBRL(l.unitPriceCents * l.quantity)}</div>
                </div>
                <Stepper value={l.quantity} onChange={(v) => cart.setQuantity(l.key, v)} label={`Quantidade de ${l.name}`} />
              </li>
            ))}
          </ul>
          {cart.lines.length === 0 && <p className="px-5 py-10 text-center text-zinc-500">Sua sacola está vazia.</p>}
          <footer className="sticky bottom-0 border-t border-zinc-200 bg-white p-4">
            <div className="mb-3 flex justify-between text-sm">
              <span className="text-zinc-500">Subtotal</span>
              <span className="font-medium">{formatBRL(cart.subtotalCents)}</span>
            </div>
            <button
              onClick={() => setStep('checkout')}
              disabled={!cart.lines.length || !store.isOpenNow}
              className="w-full rounded-xl bg-brand py-3 font-medium text-brand-contrast disabled:opacity-50"
            >
              {store.isOpenNow ? 'Continuar' : 'Loja fechada no momento'}
            </button>
          </footer>
        </>
      )}

      {step === 'checkout' && (
        <form onSubmit={submit} className="flex flex-col">
          <div className="flex flex-col gap-5 px-5 py-4">
            {modes.length > 1 && (
              <Section title="Como você quer receber?">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {modes.map(([id, label]) => (
                    <Choice key={id} checked={type === id} onSelect={() => setType(id)} name="type">
                      {label}
                    </Choice>
                  ))}
                </div>
              </Section>
            )}

            <Section title="Seus dados">
              <div className="grid gap-3 sm:grid-cols-2">
                <input required placeholder="Nome" autoComplete="name" value={form.name} onChange={set('name')} className={inputCls} />
                <input
                  required
                  placeholder="Celular com DDD"
                  type="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: maskPhone(e.target.value) }))}
                  pattern=".{14,15}"
                  title="Celular com DDD"
                  className={inputCls}
                />
              </div>
            </Section>

            {type === 'delivery' && (
              <Section title="Endereço de entrega">
                <div className="mb-3">
                  <MyLocationButton value={location} onChange={setLocation} onAddress={fillFromLocation} />
                </div>
                <div className="grid grid-cols-6 gap-3">
                  <input placeholder="CEP" value={form.zipCode} onChange={set('zipCode')} onBlur={lookupCep} inputMode="numeric" className={`${inputCls} col-span-2`} />
                  <input required placeholder="Rua" autoComplete="address-line1" value={form.street} onChange={set('street')} className={`${inputCls} col-span-4`} />
                  <input required placeholder="Número" value={form.number} onChange={set('number')} className={`${inputCls} col-span-2`} />
                  <input placeholder="Complemento" value={form.complement} onChange={set('complement')} className={`${inputCls} col-span-4`} />
                  <select required value={form.neighborhoodId} onChange={set('neighborhoodId')} className={`${inputCls} col-span-6`}>
                    <option value="">Bairro…</option>
                    {neighborhoods.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name} – {n.feeCents ? formatBRL(n.feeCents) : 'entrega grátis'}
                      </option>
                    ))}
                  </select>
                  <input placeholder="Ponto de referência" value={form.reference} onChange={set('reference')} className={`${inputCls} col-span-6`} />
                </div>
                {neighborhoods.length === 0 && <p className="mt-2 text-sm text-red-600">Esta loja ainda não cadastrou bairros de entrega.</p>}
                <p className="mt-2 text-xs text-zinc-500">Não achou seu bairro? A loja ainda não entrega aí; você pode retirar no balcão.</p>
              </Section>
            )}

            {type === 'pickup' && (
              <p className="rounded-xl bg-zinc-50 px-4 py-3 text-sm text-zinc-700">
                Retire em <strong>{store.street}, {store.number}</strong> · {store.neighborhood}. Fica pronto em {store.pickupTimeMin}–{store.pickupTimeMax} min.
              </p>
            )}

            {type === 'dine_in' && (
              <Section title="Mesa ou comanda (opcional)">
                <input placeholder="Número da mesa ou comanda, se souber" value={form.tableLabel} onChange={set('tableLabel')} className={inputCls} />
                <p className="mt-1 text-xs text-zinc-500">Não sabe o número? Tudo bem: chamamos você pelo nome.</p>
              </Section>
            )}

            <Section title={type === 'delivery' ? 'Pagamento na entrega' : 'Pagamento na loja'}>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['pix', 'Pix'],
                    ['cash', 'Dinheiro'],
                    ['credit_card', 'Cartão de crédito'],
                    ['debit_card', 'Cartão de débito'],
                  ] as const
                ).map(([id, label]) => (
                  <Choice key={id} checked={payment === id} onSelect={() => setPayment(id)} name="payment">
                    {label}
                  </Choice>
                ))}
              </div>
              {payment === 'cash' && (
                <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={needsChange} onChange={(e) => setNeedsChange(e.target.checked)} className="h-4 w-4 accent-[var(--brand-primary)]" />
                    Preciso de troco
                  </label>
                  {needsChange && (
                    <input
                      required
                      inputMode="decimal"
                      placeholder="Troco para R$"
                      value={changeFor}
                      onChange={(e) => setChangeFor(e.target.value)}
                      className={`${inputCls} w-40`}
                    />
                  )}
                </div>
              )}
            </Section>

            <Section title="Cupom de desconto">
              <CouponField
                tenantKey={tenantKey}
                storeSlug={store.slug}
                orderType={type}
                subtotalCents={cart.subtotalCents}
                deliveryFeeCents={fee}
                phone={form.phone}
                applied={coupon}
                discountCents={discount}
                problem={couponIssue}
                publicCoupons={menu.coupons ?? []}
                onApply={(c) => {
                  setCoupon(c);
                  setCouponError('');
                }}
                error={couponError}
                onError={setCouponError}
              />
            </Section>

            <Section title="Observações do pedido">
              <textarea value={form.notes} onChange={set('notes')} maxLength={300} placeholder="Ex.: interfone com defeito, ligar ao chegar" className={`${inputCls} min-h-16`} />
            </Section>
          </div>

          <footer className="sticky bottom-0 border-t border-zinc-200 bg-white p-4">
            <dl className="mb-3 flex flex-col gap-1 text-sm">
              <Row label="Subtotal" value={formatBRL(cart.subtotalCents)} />
              {type === 'delivery' && <Row label="Taxa de entrega" value={hood ? (fee ? formatBRL(fee) : 'Grátis') : 'escolha o bairro'} />}
              {discount > 0 && <Row label={`Desconto (${coupon?.code})`} value={<span className="text-emerald-700">− {formatBRL(discount)}</span>} />}
              <Row label={<strong>Total</strong>} value={<strong>{formatBRL(total)}</strong>} />
            </dl>
            {belowMin && <p className="mb-2 text-sm text-amber-700">Pedido mínimo: {formatBRL(minOrder)}</p>}
            {error && <p className="mb-2 whitespace-pre-line rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button disabled={sending || belowMin} className="w-full rounded-xl bg-brand py-3 font-medium text-brand-contrast disabled:opacity-50">
              {sending ? 'Enviando pedido…' : `Fazer pedido · ${formatBRL(total)}`}
            </button>
          </footer>
        </form>
      )}
    </Sheet>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 font-medium">{title}</legend>
      {children}
    </fieldset>
  );
}

function Choice({ checked, onSelect, name, children }: { checked: boolean; onSelect: () => void; name: string; children: ReactNode }) {
  return (
    <label className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm ${checked ? 'border-brand bg-brand/5 font-medium' : 'border-zinc-200'}`}>
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="h-4 w-4 accent-[var(--brand-primary)]" />
      {children}
    </label>
  );
}

function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex justify-between">
      <dt className="text-zinc-600">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
