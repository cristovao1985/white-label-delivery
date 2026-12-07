'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { PizzaSheet, pizzaBasePrice } from '@/components/catalog/pizza-sheet';
import { sizedLabels } from '@/lib/sized';
import { ProductSheet, Stepper } from '@/components/catalog/product-sheet';
import { ICON, OrderTypeIcon, Receipt } from '@/components/icons';
import { Alert, Button, Card, Checkbox, Field, Input, Select, Textarea } from '@/components/ui';
import { api, centsToInput, formatBRL, optionLabel, parseBRL, type Menu, type Neighborhood, type Product } from '@/lib/api';
import type { CartLine } from '@/lib/cart';
import { CHANNEL, PAYMENT_LABEL, formatPhone, type OrderChannel, type OrderDetail } from '@/lib/orders';

type Mode = 'delivery' | 'pickup' | 'counter' | 'table';
type Payment = 'cash' | 'pix' | 'credit_card' | 'debit_card' | 'voucher' | 'online' | 'marketplace';

const MODES: { id: Mode; label: string; hint: string; icon: ReactNode }[] = [
  { id: 'table', label: 'Mesa', hint: 'cliente na mesa ou comanda', icon: <OrderTypeIcon type="dine_in" /> },
  { id: 'counter', label: 'Balcão', hint: 'consumo na loja', icon: <Receipt aria-hidden strokeWidth={1.75} className={ICON} /> },
  { id: 'pickup', label: 'Retirada', hint: 'cliente busca', icon: <OrderTypeIcon type="pickup" /> },
  { id: 'delivery', label: 'Entrega', hint: 'levar no endereço', icon: <OrderTypeIcon type="delivery" /> },
];
const MANUAL_CHANNELS: OrderChannel[] = ['counter', 'phone', 'whatsapp', 'instagram', 'facebook', 'ifood', 'ninety_nine_food', 'rappi', 'aiqfome', 'other'];
const MARKETPLACES: OrderChannel[] = ['ifood', 'ninety_nine_food', 'rappi', 'aiqfome', 'other'];
const PAYMENTS: Payment[] = ['pix', 'cash', 'credit_card', 'debit_card', 'voucher', 'marketplace', 'online'];

interface FormLine extends CartLine {
  /** produto foi removido do cardápio depois do pedido */
  missing?: boolean;
}

/** Preço atual de uma pizza montada pelo cardápio (mesma regra da API). */
function pizzaLinePrice(menu: Menu, pizza: { categoryId: string; sizeId: string; flavorIds: string[] }, options: { optionId: string; quantity: number }[]) {
  const cat = menu.categories.find((c) => c.id === pizza.categoryId);
  if (!cat?.sizes?.some((s) => s.id === pizza.sizeId)) return null;
  const prices = pizza.flavorIds.map((id) => {
    const p = cat.products.find((x) => x.id === id);
    return p?.sizePromoPrices?.[pizza.sizeId] ?? p?.sizePrices?.[pizza.sizeId];
  });
  if (prices.some((p) => p === undefined)) return null;
  const opts = menu.optionGroups.flatMap((g) => g.options);
  const extra = options.reduce(
    (n, o) => n + (cat.optionSizePrices?.[o.optionId]?.[pizza.sizeId] ?? opts.find((x) => x.id === o.optionId)?.priceCents ?? 0) * o.quantity,
    0,
  );
  return pizzaBasePrice(prices as number[], menu.pizzaPricing) + extra;
}

/** Preço atual de uma linha pelo cardápio (o servidor recalcula do mesmo jeito). */
function linePrice(menu: Menu, productId: string, options: { optionId: string; quantity: number }[]) {
  const product = menu.categories.flatMap((c) => c.products).find((p) => p.id === productId);
  if (!product) return null;
  const opts = menu.optionGroups.flatMap((g) => g.options);
  const extra = options.reduce((n, o) => n + (opts.find((x) => x.id === o.optionId)?.priceCents ?? 0) * o.quantity, 0);
  return (product.promoPriceCents ?? product.priceCents) + extra;
}

export function OrderForm({ storeId, order }: { storeId: string; order?: OrderDetail }) {
  const router = useRouter();
  const editing = !!order;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [hoods, setHoods] = useState<Neighborhood[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState<Product | null>(null);
  const [pizzaPick, setPizzaPick] = useState<{ categoryId: string; sizeId?: string; flavorId?: string } | null>(null);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState(''); // '' = todas

  const [channel, setChannel] = useState<OrderChannel>(order?.channel ?? 'counter');
  const [externalId, setExternalId] = useState(order?.externalDisplayId ?? '');
  const [mode, setMode] = useState<Mode>(
    !order ? 'table' : order.type === 'dine_in' ? (order.tableLabel ? 'table' : 'counter') : order.type,
  );
  const [table, setTable] = useState(order?.tableLabel ?? '');
  const [name, setName] = useState(order && !/^(Mesa |Consumo no balcão|Retirada no balcão)/.test(order.customerName) ? order.customerName : '');
  const [phone, setPhone] = useState(formatPhone(order?.customerPhone ?? ''));
  const [addr, setAddr] = useState({
    zipCode: order?.deliveryAddress?.zipCode ?? '',
    street: order?.deliveryAddress?.street ?? '',
    number: order?.deliveryAddress?.number ?? '',
    complement: order?.deliveryAddress?.complement ?? '',
    reference: order?.deliveryAddress?.reference ?? '',
    neighborhoodId: '',
    neighborhoodName: order?.deliveryAddress?.neighborhood ?? '',
  });
  const [feeOverride, setFeeOverride] = useState<string | null>(null);
  const [discount, setDiscount] = useState(order?.discountCents ? centsToInput(order.discountCents) : '');
  const [payment, setPayment] = useState<Payment>((order?.paymentMethod as Payment) ?? 'pix');
  const [changeFor, setChangeFor] = useState(order?.changeForCents ? centsToInput(order.changeForCents) : '');
  const [isPaid, setIsPaid] = useState(order?.isPaid ?? false);
  const [notes, setNotes] = useState(order?.notes ?? '');
  const [startPreparing, setStartPreparing] = useState(true);
  const [lines, setLines] = useState<FormLine[]>(() =>
    (order?.items ?? []).map((i) => ({
      key: i.id,
      productId: i.productId ?? '',
      ...(i.pizza ? { pizza: i.pizza, flavorNames: i.options.filter((o) => !o.optionId).map((o) => o.name) } : {}),
      name: i.name,
      imageUrl: null,
      unitPriceCents: i.unitPriceCents,
      quantity: i.quantity,
      notes: i.notes ?? '',
      missing: !i.productId && !i.pizza,
      options: i.options.filter((o) => o.optionId).map((o) => ({ optionId: o.optionId ?? '', groupName: o.groupName, name: o.name, priceCents: o.unitPriceCents, quantity: o.quantity })),
    })),
  );

  // cardápio e bairros da loja
  useEffect(() => {
    Promise.all([api<Menu>(`/stores/${storeId}/menu`), api<Neighborhood[]>(`/stores/${storeId}/neighborhoods`)])
      .then(([m, n]) => {
        setMenu(m);
        setHoods(n);
        // reprecifica pelo cardápio atual e marca produtos removidos
        setLines((ls) =>
          ls.map((l) => {
            const price = l.pizza ? pizzaLinePrice(m, l.pizza, l.options) : l.productId ? linePrice(m, l.productId, l.options) : null;
            return price == null ? { ...l, missing: true } : { ...l, unitPriceCents: price };
          }),
        );
        // bairro do pedido: casa pelo nome; se não achar, fica como "outro"
        setAddr((a) => {
          const match = n.find((h) => h.name.toLowerCase() === a.neighborhoodName.toLowerCase());
          return match ? { ...a, neighborhoodId: match.id } : a.neighborhoodName ? { ...a, neighborhoodId: 'other' } : a;
        });
        if (order?.type === 'delivery') {
          const match = n.find((h) => h.name.toLowerCase() === (order.deliveryAddress?.neighborhood ?? '').toLowerCase());
          if (!match || match.feeCents !== order.deliveryFeeCents) setFeeOverride(centsToInput(order.deliveryFeeCents));
        }
      })
      .catch((e) => setError(e.message));
  }, [storeId, order]);

  const isMarketplace = MARKETPLACES.includes(channel);
  const hood = hoods.find((h) => h.id === addr.neighborhoodId);
  const fee = mode !== 'delivery' ? 0 : feeOverride !== null && feeOverride !== '' ? parseBRL(feeOverride) : (hood?.feeCents ?? 0);
  const subtotal = lines.reduce((n, l) => n + l.unitPriceCents * l.quantity, 0);
  const discountCents = discount ? parseBRL(discount) : 0;
  const total = subtotal + fee - discountCents;
  // resumo do rodapé: "3 itens · 2× X-Burguer, Coca 2 L"
  const itemCount = lines.reduce((n, l) => n + l.quantity, 0);
  const itemsSummary = lines.map((l) => `${l.quantity > 1 ? `${l.quantity}× ` : ''}${l.name}`).join(', ');

  const products = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (menu?.categories ?? [])
      .filter((c) => term || !categoryId || c.id === categoryId) // busca procura em todas as categorias
      .map((c) => ({ ...c, products: c.products.filter((p) => !term || p.name.toLowerCase().includes(term)) }))
      .filter((c) => c.products.length);
  }, [menu, search, categoryId]);

  function addProduct(p: Product) {
    if (p.optionGroupIds.length) return setPicking(p);
    setLines((ls) => {
      const same = ls.find((l) => l.productId === p.id && !l.options.length && !l.notes);
      if (same) return ls.map((l) => (l === same ? { ...l, quantity: l.quantity + 1 } : l));
      return [
        ...ls,
        { key: crypto.randomUUID(), productId: p.id, name: p.name, imageUrl: p.imageUrl, unitPriceCents: p.promoPriceCents ?? p.priceCents, quantity: 1, notes: '', options: [] },
      ];
    });
  }

  async function save() {
    setError('');
    if (!lines.length) return setError('Adicione pelo menos um produto');
    if (lines.some((l) => l.missing)) return setError('Remova os itens que não estão mais no cardápio');
    if (mode === 'table' && !table.trim()) return setError('Informe a mesa ou comanda');
    if (mode === 'delivery' && !addr.neighborhoodId) return setError('Escolha o bairro');
    if (total < 0) return setError('O desconto é maior que o valor do pedido');

    const body = {
      channel: channel === 'catalog' ? 'counter' : channel, // pedido do catálogo continua do catálogo (a API mantém)
      ...(isMarketplace && externalId.trim() ? { externalDisplayId: externalId.trim() } : {}),
      type: mode === 'delivery' ? 'delivery' : mode === 'pickup' ? 'pickup' : 'dine_in',
      ...(mode === 'table' ? { tableLabel: table.trim() } : {}),
      customer: { ...(name.trim() ? { name: name.trim() } : {}), ...(phone.replace(/\D/g, '') ? { phone } : {}) },
      ...(mode === 'delivery'
        ? {
            address: {
              ...(addr.zipCode ? { zipCode: addr.zipCode } : {}),
              street: addr.street,
              number: addr.number,
              ...(addr.complement ? { complement: addr.complement } : {}),
              ...(addr.reference ? { reference: addr.reference } : {}),
              ...(addr.neighborhoodId === 'other' ? { neighborhoodName: addr.neighborhoodName } : { neighborhoodId: addr.neighborhoodId }),
            },
            ...(feeOverride !== null && feeOverride !== '' ? { deliveryFeeCents: parseBRL(feeOverride) } : {}),
          }
        : {}),
      ...(discountCents ? { discountCents } : {}),
      paymentMethod: payment,
      ...(payment === 'cash' && changeFor ? { changeForCents: parseBRL(changeFor) } : {}),
      isPaid,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      items: lines.map((l) => ({
        ...(l.pizza ? { pizza: l.pizza } : { productId: l.productId }),
        quantity: l.quantity,
        ...(l.notes.trim() ? { notes: l.notes.trim() } : {}),
        options: l.options.map((o) => ({ optionId: o.optionId, quantity: o.quantity })),
      })),
      ...(editing ? {} : { startPreparing }),
    };

    setSaving(true);
    try {
      if (editing) await api(`/orders/${order.id}`, { method: 'PUT', json: body });
      else await api(`/stores/${storeId}/orders`, { method: 'POST', json: body });
      router.push('/painel/pedidos');
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  if (!menu) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando cardápio…</p>;

  // rodapé do pedido: itens, valores, total e salvar (largura toda, fixo embaixo, no celular e no computador)
  const summary = (
    <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-6">
      <div className="min-w-0 md:flex-1">
        <p className="truncate text-sm text-zinc-600" title={itemsSummary}>
          {itemCount ? (
            <>
              <strong className="text-zinc-900">
                {itemCount} {itemCount === 1 ? 'item' : 'itens'}
              </strong>{' '}
              · {itemsSummary}
            </>
          ) : (
            'Nenhum item ainda: toque nos produtos para adicionar.'
          )}
        </p>
        <p className="flex flex-wrap gap-x-3 text-xs text-zinc-500">
          <span>Subtotal {formatBRL(subtotal)}</span>
          {mode === 'delivery' && <span>Entrega {formatBRL(fee)}</span>}
          {discountCents > 0 && <span>Desconto − {formatBRL(discountCents)}</span>}
        </p>
        {error && (
          <div className="mt-2">
            <Alert>{error}</Alert>
          </div>
        )}
      </div>
      <div className="flex items-center gap-3">
        <div className="mr-auto md:mr-0 md:text-right">
          <div className="text-xs text-zinc-500">Total</div>
          <div className="text-xl font-semibold tabular-nums">{formatBRL(Math.max(total, 0))}</div>
        </div>
        <Button variant="ghost" className="whitespace-nowrap px-3" onClick={() => router.push('/painel/pedidos')}>
          Cancelar
        </Button>
        <Button disabled={saving} onClick={save} className="whitespace-nowrap px-5">
          {saving ? 'Salvando…' : editing ? 'Salvar alterações' : 'Lançar pedido'}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="grid gap-4 pb-44 md:pb-28 lg:grid-cols-[1fr_420px]">
      {/* -------------------------------------------------- produtos */}
      {/* computador: coluna fixa com rolagem própria (rolar o pedido não move os produtos) */}
      <section className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-8.5rem)] lg:self-start">
        <Input placeholder="Buscar produto…" value={search} onChange={(e) => setSearch(e.target.value)} />
        {(menu?.categories.length ?? 0) > 1 && (
          <div className="-mx-1 flex shrink-0 gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:thin]">
            {[{ id: '', name: 'Todas' }, ...(menu?.categories ?? [])].map((c) => (
              <button
                key={c.id || 'all'}
                type="button"
                onClick={() => setCategoryId(c.id)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs ${categoryId === c.id ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-50'}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
        <div className="flex max-h-[45dvh] min-h-0 flex-col gap-3 overflow-y-auto rounded-xl pr-1 [scrollbar-width:thin] lg:max-h-none lg:flex-1">
          {products.map((c) => (
            <div key={c.id}>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">{c.name}</h3>
              {c.kind === 'pizza' && (
                <div className="mb-2 flex flex-wrap gap-2">
                  {(c.sizes ?? []).map((sz) => (
                    <button
                      key={sz.id}
                      onClick={() => setPizzaPick({ categoryId: c.id, sizeId: sz.id })}
                      className="rounded-lg bg-brand px-3 py-2 text-sm font-medium text-brand-contrast hover:opacity-90"
                    >
                      {sizedLabels(c).item} {sz.name}
                      {sizedLabels(c).mixes && <span className="block text-xs font-normal opacity-80">{sizedLabels(c).count(sz.maxFlavors)}</span>}
                    </button>
                  ))}
                </div>
              )}
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">
                {c.products.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => (c.kind === 'pizza' ? setPizzaPick({ categoryId: c.id, flavorId: p.id }) : addProduct(p))}
                      className="flex h-full w-full flex-col rounded-lg bg-white px-2.5 py-2 text-left text-sm shadow-sm ring-1 ring-zinc-200 hover:ring-brand"
                    >
                      <span className="font-medium leading-tight">{p.name}</span>
                      <span className="mt-auto pt-1 text-zinc-600">
                        {(p.optionGroupIds.length > 0 || c.kind === 'pizza') && <span className="text-xs text-zinc-400">a partir de </span>}
                        {formatBRL(p.promoPriceCents ?? p.priceCents)}
                      </span>
                      {!p.isAvailable && <span className="text-xs font-medium text-red-600">Esgotado</span>}
                      {!p.showInCatalog && <span className="text-xs text-zinc-400">fora do catálogo</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {products.length === 0 && <p className="py-6 text-center text-sm text-zinc-400">Nenhum produto encontrado.</p>}
        </div>
      </section>

      {/* -------------------------------------------------- pedido */}
      <section className="flex flex-col gap-4">
        <Card title="Itens">
          <ul className="divide-y divide-zinc-100">
            {lines.map((l) => (
              <li key={l.key} className="flex items-start gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className={`font-medium ${l.missing ? 'text-red-600 line-through' : ''}`}>{l.name}</div>
                  {l.missing && <div className="text-xs text-red-600">Não está mais no cardápio: remova este item</div>}
                  {l.flavorNames?.map((n) => (
                    <div key={n} className="text-xs text-zinc-700">
                      {n}
                    </div>
                  ))}
                  {l.options.map((o) => (
                    <div key={o.optionId} className="text-xs text-zinc-500">
                      {o.quantity > 1 && `${o.quantity}x `}
                      {optionLabel(o)}
                    </div>
                  ))}
                  <input
                    value={l.notes}
                    onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, notes: e.target.value.slice(0, 200) } : x)))}
                    placeholder="+ observação"
                    className="mt-1 w-full rounded border-0 bg-transparent p-0 text-xs text-amber-800 placeholder:text-zinc-400 focus:ring-0"
                  />
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Stepper
                    value={l.quantity}
                    onChange={(v) => setLines((ls) => (v <= 0 ? ls.filter((x) => x.key !== l.key) : ls.map((x) => (x.key === l.key ? { ...x, quantity: v } : x))))}
                    label={`Quantidade de ${l.name}`}
                  />
                  <span className="text-xs">{formatBRL(l.unitPriceCents * l.quantity)}</span>
                </div>
              </li>
            ))}
            {lines.length === 0 && <li className="py-4 text-center text-sm text-zinc-400">Toque nos produtos para adicionar.</li>}
          </ul>
        </Card>

        <Card title="Atendimento">
          <div className="flex flex-col gap-4">
            <ModeSelector value={mode} onChange={setMode} />
            {mode === 'table' && (
              <Field label="Mesa ou comanda">
                <Input autoFocus value={table} onChange={(e) => setTable(e.target.value)} placeholder="ex.: 12" inputMode="numeric" />
              </Field>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={mode === 'delivery' ? 'Nome do cliente' : 'Nome do cliente (opcional)'}>
                <Input value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Telefone (opcional)">
                <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(11) 90000-0000" />
              </Field>
            </div>
            {mode === 'delivery' && (
              <div className="grid grid-cols-6 gap-3">
                <Field label="Rua" className="col-span-4">
                  <Input value={addr.street} onChange={(e) => setAddr({ ...addr, street: e.target.value })} />
                </Field>
                <Field label="Número" className="col-span-2">
                  <Input value={addr.number} onChange={(e) => setAddr({ ...addr, number: e.target.value })} />
                </Field>
                <Field label="Complemento" className="col-span-3">
                  <Input value={addr.complement} onChange={(e) => setAddr({ ...addr, complement: e.target.value })} />
                </Field>
                <Field label="CEP" className="col-span-3">
                  <Input value={addr.zipCode} onChange={(e) => setAddr({ ...addr, zipCode: e.target.value })} />
                </Field>
                <Field label="Bairro" className="col-span-6">
                  <Select value={addr.neighborhoodId} onChange={(e) => setAddr({ ...addr, neighborhoodId: e.target.value })}>
                    <option value="">Escolha…</option>
                    {hoods.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} – {formatBRL(h.feeCents)}
                        {h.isActive ? '' : ' (inativo)'}
                      </option>
                    ))}
                    <option value="other">Outro bairro (digitar)</option>
                  </Select>
                </Field>
                {addr.neighborhoodId === 'other' && (
                  <Field label="Nome do bairro" className="col-span-6">
                    <Input value={addr.neighborhoodName} onChange={(e) => setAddr({ ...addr, neighborhoodName: e.target.value })} />
                  </Field>
                )}
                <Field label="Referência" className="col-span-4">
                  <Input value={addr.reference} onChange={(e) => setAddr({ ...addr, reference: e.target.value })} />
                </Field>
                <Field label="Taxa (R$)" className="col-span-2" hint={feeOverride === null ? 'do bairro' : 'manual'}>
                  <Input
                    inputMode="decimal"
                    value={feeOverride ?? centsToInput(hood?.feeCents ?? 0)}
                    onChange={(e) => setFeeOverride(e.target.value)}
                  />
                </Field>
              </div>
            )}
          </div>
        </Card>

        <Card title="Origem e pagamento">
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Origem do pedido">
                {channel === 'catalog' ? (
                  <Input value="Catálogo online" disabled />
                ) : (
                  <Select
                    value={channel}
                    onChange={(e) => {
                      const c = e.target.value as OrderChannel;
                      setChannel(c);
                      if (MARKETPLACES.includes(c)) {
                        setPayment('marketplace');
                        setIsPaid(true);
                      }
                    }}
                  >
                    {MANUAL_CHANNELS.map((c) => (
                      <option key={c} value={c}>
                        {CHANNEL[c].label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              {isMarketplace && (
                <Field label="Código na plataforma">
                  <Input value={externalId} onChange={(e) => setExternalId(e.target.value)} placeholder="ex.: 4821" />
                </Field>
              )}
              <Field label="Pagamento">
                <Select
                  value={payment}
                  onChange={(e) => {
                    const p = e.target.value as Payment;
                    setPayment(p);
                    if (p === 'marketplace' || p === 'online') setIsPaid(true);
                  }}
                >
                  {PAYMENTS.map((p) => (
                    <option key={p} value={p}>
                      {PAYMENT_LABEL[p]}
                    </option>
                  ))}
                </Select>
              </Field>
              {payment === 'cash' && (
                <Field label="Troco para (R$)">
                  <Input inputMode="decimal" value={changeFor} onChange={(e) => setChangeFor(e.target.value)} placeholder="opcional" />
                </Field>
              )}
              <Field label="Desconto (R$)">
                <Input inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0,00" />
              </Field>
            </div>
            <div className="flex flex-wrap gap-5">
              <Checkbox label="Já está pago" checked={isPaid} onChange={(e) => setIsPaid(e.target.checked)} />
              {!editing && (
                <Checkbox label="Enviar direto para preparo" checked={startPreparing} onChange={(e) => setStartPreparing(e.target.checked)} />
              )}
            </div>
            <Field label="Observações do pedido">
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
            </Field>
          </div>
        </Card>

        {/* rodapé fixo na largura da página (ao lado do menu lateral); a página tem folga embaixo para nada ficar escondido */}
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 px-4 py-3 shadow-[0_-6px_16px_rgba(0,0,0,0.08)] backdrop-blur md:left-60 md:px-8">
          {summary}
        </div>
      </section>

      {pizzaPick && (() => {
        const cat = menu.categories.find((x) => x.id === pizzaPick.categoryId);
        if (!cat) return null;
        return (
          <PizzaSheet
            category={{
              ...cat,
              sizes: cat.sizes ?? [],
              // preço cobrado = promoção, quando há (igual à API)
              products: cat.products.map((p) => ({
                ...p,
                sizePrices: { ...p.sizePrices, ...p.sizePromoPrices },
                sizeRegularPrices: Object.fromEntries(Object.keys(p.sizePromoPrices ?? {}).map((sid) => [sid, p.sizePrices?.[sid] ?? 0])),
              })),
            }}
            groups={menu.optionGroups.map((g) => ({
              ...g,
              options: g.options.map((o) => ({ ...o, sizePrices: cat.optionSizePrices?.[o.id] })),
            }))}
            pricing={menu.pizzaPricing}
            initialSizeId={pizzaPick.sizeId}
            initialFlavorId={pizzaPick.flavorId}
            canOrder
            allowUnavailable
            onClose={() => setPizzaPick(null)}
            onAdd={(line) => {
              setLines((ls) => [...ls, { ...line, key: crypto.randomUUID() }]);
              setPizzaPick(null);
            }}
          />
        );
      })()}

      {picking && (
        <ProductSheet
          product={picking}
          groups={picking.optionGroupIds.map((id) => menu.optionGroups.find((g) => g.id === id)).filter((g): g is NonNullable<typeof g> => !!g)}
          canOrder
          allowUnavailable
          onClose={() => setPicking(null)}
          onAdd={(line) => {
            setLines((ls) => [...ls, { ...line, key: crypto.randomUUID() }]);
            setPicking(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * Tipo de atendimento: seletor em pílulas com um destaque que desliza até a opção escolhida.
 * Ícone grande, nome e a dica embaixo da escolhida.
 */
function ModeSelector({ value, onChange }: { value: Mode; onChange: (m: Mode) => void }) {
  const index = Math.max(0, MODES.findIndex((m) => m.id === value));
  return (
    <div className="flex flex-col gap-1.5">
      <div role="radiogroup" aria-label="Tipo de atendimento" className="relative grid grid-cols-4 rounded-2xl bg-zinc-100 p-1 ring-1 ring-inset ring-zinc-200">
        {/* destaque que desliza */}
        <span
          aria-hidden
          className="absolute inset-y-1 left-1 rounded-xl bg-white shadow-sm ring-1 ring-brand/40 transition-transform duration-300 ease-out"
          style={{ width: 'calc((100% - 0.5rem) / 4)', transform: `translateX(${index * 100}%)` }}
        />
        {MODES.map((m) => {
          const active = m.id === value;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(m.id)}
              className={`relative z-10 flex flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-sm font-medium transition-colors ${
                active ? 'text-zinc-900' : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors [&_svg]:h-5 [&_svg]:w-5 ${
                  active ? 'bg-brand text-brand-contrast [&_svg]:text-brand-contrast' : 'bg-white text-zinc-600 ring-1 ring-zinc-200'
                }`}
              >
                {m.icon}
              </span>
              {m.label}
            </button>
          );
        })}
      </div>
      <p className="text-center text-xs text-zinc-500">{MODES[index].hint}</p>
    </div>
  );
}
