'use client';

import { Plus, Search, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { pizzaBasePrice } from '@/components/catalog/pizza-sheet';
import { sizedLabels } from '@/lib/sized';
import { ProductSheet, Stepper } from '@/components/catalog/product-sheet';
import { ICON, OrderTypeIcon, Receipt } from '@/components/icons';
import { Alert, Button, Card, Checkbox, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { api, centsToInput, formatBRL, optionLabel, paidGroupIds, parseBRL, type Menu, type Neighborhood, type Product, type Store } from '@/lib/api';
import { notify } from '@/lib/notify';
import { useCan } from '@/lib/permissions';
import { lineTotal, type CartLine } from '@/lib/cart';
import { byName, fold, hasWords } from '@/lib/text';
import { StreetSearch } from '@/components/street-search';
import { qtyLabel } from '@/lib/weight';
import { GramsInput } from './grams-input';
import { MenuPizzaSheet } from './menu-pizza-sheet';
import { fromTables, ordersHome, useWhatsEmbed } from '@/lib/whats-embed';
import { KIND_LABEL, type CustomerMatch } from '@/lib/customers';
import { rewardValue, type PointsReward } from '@/lib/points';
import { PeopleStepper } from './people-field';
import { PointsOption } from './points-option';
import { NewPersonRow, TabOff } from './tab-option';
import { CHANNEL, PAYMENT_LABEL, accountNumber, cleanTab, tabName, formatPhone, openTabs, type BoardOrder, type OrderChannel, type OrderDetail } from '@/lib/orders';
import { saleDaysLabel } from '@/lib/sale-days';

type Mode = 'delivery' | 'pickup' | 'counter' | 'table';
type Payment = 'cash' | 'pix' | 'credit_card' | 'debit_card' | 'voucher' | 'online' | 'marketplace' | 'tab';

const MODES: { id: Mode; label: string; hint: string; icon: ReactNode }[] = [
  { id: 'table', label: 'Mesa', hint: 'cliente na mesa, comanda ou pelo nome', icon: <OrderTypeIcon type="dine_in" /> },
  { id: 'counter', label: 'Balcão', hint: 'consumo na loja', icon: <Receipt aria-hidden strokeWidth={1.75} className={ICON} /> },
  { id: 'pickup', label: 'Retirada', hint: 'cliente busca', icon: <OrderTypeIcon type="pickup" /> },
  { id: 'delivery', label: 'Entrega', hint: 'levar no endereço', icon: <OrderTypeIcon type="delivery" /> },
];
const MANUAL_CHANNELS: OrderChannel[] = ['counter', 'phone', 'whatsapp', 'instagram', 'facebook', 'ifood', 'ninety_nine_food', 'quero', 'rappi', 'aiqfome', 'other'];
const MARKETPLACES: OrderChannel[] = ['ifood', 'ninety_nine_food', 'quero', 'rappi', 'aiqfome', 'other'];
const PAYMENTS: Payment[] = ['pix', 'cash', 'credit_card', 'debit_card', 'voucher', 'marketplace', 'online', 'tab'];

interface FormLine extends CartLine {
  /** produto foi removido do cardápio depois do pedido */
  missing?: boolean;
  /** valor na hora: o preço é o digitado (o servidor usa o valor do item) */
  openPrice?: boolean;
  /** quanto já estava no pedido: o balcão não diminui nem tira */
  launched?: number;
}

/** Pedido lido da conversa do WhatsApp pela I.A. (só o que deu para entender). */
export interface OrderFill {
  type: 'delivery' | 'pickup' | null;
  name: string | null;
  phone: string | null;
  address: { street: string; number: string; complement: string; reference: string; neighborhoodId: string | null } | null;
  paymentMethod: 'pix' | 'cash' | 'credit_card' | 'debit_card' | 'voucher' | null;
  changeForCents: number | null;
  notes: string | null;
  items: { productId?: string; pizza?: { categoryId: string; sizeId: string; flavorIds: string[] }; quantity: number; notes: string; options: { optionId: string; quantity: number }[] }[];
  /** o que não deu para casar com o cardápio */
  warnings: string[];
}

/** Itens lidos da conversa com nome e preço do cardápio. O que saiu do cardápio fica de fora. */
function fillLines(menu: Menu, items: OrderFill['items']): FormLine[] {
  const products = menu.categories.flatMap((c) => c.products);
  return items.flatMap((i): FormLine[] => {
    const options = i.options.flatMap((o) => {
      const group = menu.optionGroups.find((g) => g.options.some((x) => x.id === o.optionId));
      const option = group?.options.find((x) => x.id === o.optionId);
      return group && option ? [{ optionId: option.id, groupName: group.name, name: option.name, priceCents: option.priceCents, quantity: o.quantity }] : [];
    });
    const common = { key: crypto.randomUUID(), quantity: i.quantity, notes: i.notes, options };
    if (i.pizza) {
      const pizza = i.pizza;
      const cat = menu.categories.find((c) => c.id === pizza.categoryId);
      const size = cat?.sizes?.find((s) => s.id === pizza.sizeId);
      const price = pizzaLinePrice(menu, pizza, options);
      if (!cat || !size || price == null) return [];
      const names = pizza.flavorIds.map((id) => cat.products.find((p) => p.id === id)!.name);
      const part = ['', '', '½ ', '⅓ ', '¼ '][names.length] ?? '';
      return [{ ...common, productId: '', pizza, flavorNames: names.map((n) => part + n), name: `${sizedLabels(cat).item} ${size.name}`, imageUrl: null, unitPriceCents: price }];
    }
    const product = products.find((p) => p.id === i.productId);
    const price = product && linePrice(menu, product.id, options);
    if (!product || price == null) return [];
    return [{ ...common, productId: product.id, name: product.name, imageUrl: product.imageUrl, unitPriceCents: price, soldByWeight: product.soldByWeight || undefined }];
  });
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
  // fracionado: só o preço de 100 g (complementos entram uma vez, em lineTotal)
  return (product.promoPriceCents ?? product.priceCents) + (product.soldByWeight ? 0 : extra);
}

/** a partir desta largura o cardápio cabe ao lado dos itens */
const WIDE = '(min-width: 1200px)';
const watchWide = (cb: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};

/** computador (mouse): dá para pôr o cursor num campo sem abrir teclado na tela */
const hasMouse = () => typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;

/** itens escolhidos antes de ver que a comanda já estava aberta: vão junto para a edição dela */
const CARRY_KEY = 'dwl.comanda.itens';
function carried(orderId: string | undefined): FormLine[] | null {
  if (!orderId || typeof window === 'undefined') return null;
  try {
    const v = JSON.parse(sessionStorage.getItem(CARRY_KEY) ?? 'null');
    return v?.orderId === orderId && Array.isArray(v.lines) ? v.lines : null;
  } catch {
    return null;
  }
}

export function OrderForm({
  storeId,
  order,
  initial,
  fill,
  startAdding,
  onClose,
  onCreated,
}: {
  storeId: string;
  order?: OrderDetail;
  /** pedido novo já com o cliente e a origem (ex.: conversa do WhatsApp) */
  initial?: { channel: OrderChannel; mode: Mode; name: string; phone: string; table?: string };
  /** chega depois de a tela abrir: preenche o que ainda está vazio */
  fill?: OrderFill;
  /** pedido aberto: a pessoa veio para somar produtos */
  startAdding?: boolean;
  /** depois de salvar ou cancelar; sem isto, volta para os pedidos */
  onClose?: () => void;
  /** pedido novo gravado */
  onCreated?: (order: OrderDetail) => void;
}) {
  const router = useRouter();
  const embedded = useWhatsEmbed();
  /** perfil Balcão: lança e soma itens; pagamento, desconto e taxas são do caixa (a API também confere) */
  const counter = !useCan()('orders.manage');
  // volta para o quadro da mesma loja
  const leave = () => {
    const home = ordersHome();
    if (onClose) onClose();
    else router.push(home === '/painel/pedidos' ? `${home}?loja=${storeId}` : home);
  };
  const editing = !!order;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [hoods, setHoods] = useState<Neighborhood[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState<Product | null>(null);
  const [pizzaPick, setPizzaPick] = useState<{ categoryId: string; sizeId?: string; flavorId?: string } | null>(null);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState(''); // categoria aberta (começa pela primeira)

  const [channel, setChannel] = useState<OrderChannel>(order?.channel ?? initial?.channel ?? 'counter');
  const [externalId, setExternalId] = useState(order?.externalDisplayId ?? '');
  const [mode, setMode] = useState<Mode>(
    !order ? (initial?.mode ?? 'table') : order.type === 'dine_in' ? (order.tableLabel || order.waiterId || order.serviceFeeCents ? 'table' : 'counter') : order.type,
  );
  const [table, setTable] = useState(order?.tableLabel ?? initial?.table ?? '');
  const [people, setPeople] = useState(order?.people ?? 0);
  const [name, setName] = useState(order && !/^(Mesa |Consumo no balcão|Retirada no balcão)/.test(order.customerName) ? order.customerName : (initial?.name ?? ''));
  const [phone, setPhone] = useState(formatPhone(order?.customerPhone ?? initial?.phone ?? ''));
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
  /** taxa extra em valor (opcional), ex.: cobrir a taxa de outra plataforma */
  const [extraFee, setExtraFee] = useState(order?.extraFeeCents ? centsToInput(order.extraFeeCents) : '');
  // vazio: o cliente escolhe a forma na hora de pagar
  const [payment, setPayment] = useState<Payment | ''>((order?.paymentMethod as Payment) ?? '');
  const [changeFor, setChangeFor] = useState(order?.changeForCents ? centsToInput(order.changeForCents) : '');
  const [isPaid, setIsPaid] = useState(order?.isPaid ?? false);
  const [notes, setNotes] = useState(order?.notes ?? '');
  const [startPreparing, setStartPreparing] = useState(true);
  /** garçons e taxa de serviço da loja */
  const [storeCfg, setStoreCfg] = useState<{ useWaiters: boolean; serviceFeePercent: number | null; acceptsTab: boolean | null; city: string; state: string }>({
    useWaiters: false,
    serviceFeePercent: null,
    acceptsTab: null, // carregando
    city: '',
    state: '',
  });
  const [waiters, setWaiters] = useState<{ id: string; name: string }[]>([]);
  const [waiterId, setWaiterId] = useState(order?.waiterId ?? '');
  /** loja que usa o caixa, com o caixa fechado agora */
  const [cashClosed, setCashClosed] = useState(false);
  const [serviceFee, setServiceFee] = useState(order?.items.length ? (order.serviceFeeCents ?? 0) > 0 : true);
  /** janela de escolha dos produtos */
  // pedido novo já começa pelos produtos (na janela do WhatsApp não: lá os itens podem vir da conversa);
  // e também quem veio da comanda aberta sem nenhum item escolhido
  const [catalogOpen, setCatalogOpen] = useState(() => (!order && !onClose) || !!startAdding || carried(order?.id)?.length === 0);
  /** 1 produtos · 2 atendimento · 3 pagamento */
  const [step, setStep] = useState<1 | 2 | 3>(1);
  /** tela larga: o cardápio fica na página, com os itens sempre à vista ao lado */
  const wide = useSyncExternalStore(watchWide, () => window.matchMedia(WIDE).matches, () => false);
  const itemsList = useRef<HTMLUListElement>(null);
  /** produto "valor na hora" esperando o valor */
  const [askPrice, setAskPrice] = useState<{ product: Product; value: string } | null>(null);
  const [lines, setLines] = useState<FormLine[]>(() => [
    ...(order?.items ?? []).map((i) => ({
      key: i.id,
      productId: i.productId ?? '',
      ...(i.pizza ? { pizza: i.pizza, flavorNames: i.options.filter((o) => !o.optionId).map((o) => o.name) } : {}),
      name: i.name,
      imageUrl: null,
      unitPriceCents: i.unitPriceCents,
      quantity: i.quantity,
      launched: i.quantity,
      soldByWeight: i.soldByWeight || undefined,
      notes: i.notes ?? '',
      missing: !i.productId && !i.pizza,
      options: i.options.filter((o) => o.optionId).map((o) => ({ optionId: o.optionId ?? '', groupName: o.groupName, name: o.name, priceCents: o.unitPriceCents, quantity: o.quantity })),
    })),
    ...(carried(order?.id) ?? []),
  ]);
  useEffect(() => sessionStorage.removeItem(CARRY_KEY), []);
  // item novo entra no fim da lista: rola até ele
  const lineCount = useRef(lines.length);
  useEffect(() => {
    if (lines.length > lineCount.current) itemsList.current?.scrollTo({ top: itemsList.current.scrollHeight });
    lineCount.current = lines.length;
  }, [lines.length]);

  // comanda com conta aberta: avisa para somar nela, em vez de abrir outra
  const [tabOrder, setTabOrder] = useState<BoardOrder | null>(null);
  // na edição, só quando o número mudou (ficariam duas contas iguais)
  const tabCode = !onClose && mode === 'table' && cleanTab(table) !== cleanTab(order?.tableLabel ?? '') ? cleanTab(table) : '';
  useEffect(() => {
    if (!tabCode) return;
    let stale = false;
    const t = setTimeout(
      () =>
        api<BoardOrder[]>(`/stores/${storeId}/orders/board`)
          .then((list) => !stale && setTabOrder(openTabs(list, tabCode)[0] ?? null))
          .catch(() => {}),
      300,
    );
    return () => {
      stale = true;
      clearTimeout(t);
      setTabOrder(null);
    };
  }, [tabCode, storeId]);

  // cardápio e bairros da loja
  useEffect(() => {
    Promise.all([api<Menu>(`/stores/${storeId}/menu`), api<Neighborhood[]>(`/stores/${storeId}/neighborhoods`)])
      .then(([m, n]) => {
        setMenu(m);
        const first = [...m.categories].sort(byName);
        setCategoryId((id) => id || first.find((c) => c.products.length)?.id || first[0]?.id || '');
        setHoods(n);
        // reprecifica pelo cardápio atual e marca produtos removidos
        setLines((ls) =>
          ls.map((l) => {
            const prod = l.productId ? m.categories.flatMap((c) => c.products).find((p) => p.id === l.productId) : undefined;
            // valor na hora: continua o valor lançado
            if (prod?.openPrice) return { ...l, openPrice: true };
            const price = l.pizza ? pizzaLinePrice(m, l.pizza, l.options) : l.productId ? linePrice(m, l.productId, l.options) : null;
            if (price == null) return { ...l, missing: true };
            return { ...l, unitPriceCents: price, soldByWeight: prod?.soldByWeight || undefined };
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

  // o que a I.A. leu da conversa entra uma vez, sem passar por cima do que a pessoa já fez
  const filled = useRef<OrderFill | null>(null);
  useEffect(() => {
    if (!fill || !menu || filled.current === fill) return;
    filled.current = fill;
    queueMicrotask(() => {
      setLines((ls) => (ls.length ? ls : fillLines(menu, fill.items)));
      if (fill.type) setMode(fill.type);
      if (fill.name) setName((n) => n.trim() || fill.name!);
      if (fill.phone) setPhone((p) => (p.replace(/\D/g, '') ? p : formatPhone(fill.phone!)));
      const a = fill.address;
      // o endereço dito agora vale mais que o último do cadastro
      if (a?.street) setAddr((cur) => ({ ...cur, zipCode: '', street: a.street, number: a.number, complement: a.complement, reference: a.reference, neighborhoodId: a.neighborhoodId ?? '', neighborhoodName: hoods.find((h) => h.id === a.neighborhoodId)?.name ?? '' }));
      if (fill.paymentMethod) setPayment((p) => p || fill.paymentMethod!);
      if (fill.changeForCents) setChangeFor((c) => c || centsToInput(fill.changeForCents));
      if (fill.notes) setNotes((n) => n.trim() || fill.notes!);
    });
  }, [fill, menu, hoods]);

  // configurações da loja: preparo automático (pedido novo), garçons e taxa de serviço
  useEffect(() => {
    api<Store>(`/stores/${storeId}`)
      .then((s) => {
        if (!editing) setStartPreparing(s.autoPrepareManual ?? true);
        setStoreCfg({ useWaiters: !!s.useWaiters, serviceFeePercent: s.serviceFeePercent ?? null, acceptsTab: !!s.acceptsTab, city: s.city, state: s.state });
        if (s.useWaiters) api<{ id: string; name: string }[]>(`/stores/${storeId}/waiters`).then(setWaiters).catch(() => {});
      })
      .catch(() => {});
    if (!editing && !counter)
      api<{ register: unknown; usesCash?: boolean }>(`/stores/${storeId}/cash/current`)
        .then((c) => setCashClosed(!c.register && !!c.usesCash))
        .catch(() => {});
  }, [storeId, editing, counter]);

  // cliente pelo WhatsApp: com DDD + número, busca o cadastro e os pedidos anteriores
  const [lookup, setLookup] = useState<LookupState>({ status: 'idle' });
  /** endereço que o painel preencheu sozinho: o atendente confirma com o cliente (ele pode estar fora de casa) */
  const [lastAddress, setLastAddress] = useState<LookupAddress | null>(null);
  const phoneDigits = phone.replace(/\D/g, '');
  useEffect(() => {
    if (phoneDigits.length < 10) {
      queueMicrotask(() => setLookup({ status: 'idle' }));
      return;
    }
    let alive = true;
    const t = setTimeout(async () => {
      setLookup({ status: 'loading' });
      try {
        const c = await api<CustomerLookup>(`/stores/${storeId}/customers/lookup?phone=${phoneDigits}`);
        if (!alive) return;
        setLookup({ status: 'done', customer: c });
        // pedido novo: preenche o que ainda está vazio (nome e, na entrega, o último endereço)
        if (!editing && c.found) {
          if (c.name) setName((n) => n.trim() || c.name!);
          if (c.addresses[0]) {
            setAddr((a) => (a.street.trim() ? a : addressFields(c.addresses[0], hoods, a)));
            // o cliente disse o endereço nesta conversa: não é lembrança do último pedido
            setLastAddress(fill?.address?.street ? null : c.addresses[0]);
          }
        }
      } catch {
        if (alive) setLookup({ status: 'idle' });
      }
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- busca só quando o número muda
  }, [phoneDigits, storeId]);

  // cliente pelo nome: enquanto digita o nome (sem WhatsApp ainda), sugere quem já pediu na loja
  const nameInput = useRef<HTMLDivElement>(null);
  const [nameQuery, setNameQuery] = useState('');
  const [matches, setMatches] = useState<CustomerMatch[]>([]);
  const [matchesOpen, setMatchesOpen] = useState(false);
  /** cadastro escolhido na lista (vale até mudar o nome ou o telefone) */
  const [picked, setPicked] = useState<{ id?: string; courierId?: string; isNew?: boolean } | null>(null);
  // fiado: a conta tem dono certo (da lista, pelo telefone, cadastro novo confirmado ou o mesmo que já estava no pedido)
  const tabOwner = !!name.trim() && (!!picked || phoneDigits.length >= 10 || (order?.paymentMethod === 'tab' && name.trim() === order.customerName));
  const offerNew = payment === 'tab' && !tabOwner && name.trim().length >= 2;
  const nameTerm = phoneDigits.length >= 10 ? '' : nameQuery.trim();
  useEffect(() => {
    if (nameTerm.replace(/\s/g, '').length < 2) {
      queueMicrotask(() => setMatches([]));
      return;
    }
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const r = await api<CustomerMatch[]>(`/stores/${storeId}/customers/search?name=${encodeURIComponent(nameTerm)}`);
        if (alive) setMatches(r);
      } catch {
        if (alive) setMatches([]);
      }
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [nameTerm, storeId]);

  function pickCustomer(c: CustomerMatch) {
    setName(c.name);
    setPhone(formatPhone(c.phone ?? ''));
    setPicked(c.id ? { id: c.id } : c.courierId ? { courierId: c.courierId } : null);
    setNameQuery('');
    setMatches([]);
    setMatchesOpen(false);
  }

  /** prêmio do programa de pontos escolhido para este pedido */
  const [rewardId, setRewardId] = useState('');
  function applyAddress(a: LookupAddress) {
    setAddr((cur) => addressFields(a, hoods, cur));
    setLastAddress(null);
    setFeeOverride(null);
  }

  const isMarketplace = MARKETPLACES.includes(channel);
  const hood = hoods.find((h) => h.id === addr.neighborhoodId);
  const fee = mode !== 'delivery' ? 0 : feeOverride !== null && feeOverride !== '' ? parseBRL(feeOverride) : (hood?.feeCents ?? 0);
  const subtotal = lines.reduce((n, l) => n + lineTotal(l), 0);
  // pontos do cliente: o prêmio entra no lugar do desconto digitado
  const usedPoints = !!order?.pointsUsed && order.discountCents > 0;
  const points = !counter && lookup.status === 'done' && !isMarketplace && !usedPoints && !order?.couponCode ? lookup.customer.points : null;
  const productOf = (r: PointsReward) => menu?.categories.flatMap((c) => c.products).find((p) => p.id === r.productId);
  const valueOf = (r: PointsReward) => {
    const p = r.productId ? productOf(r) : undefined;
    const here = !!p && lines.some((l) => l.productId === p.id);
    const v = rewardValue(r, { subtotalCents: subtotal, feeCents: fee, delivery: mode === 'delivery', productPriceCents: p && here ? (p.promoPriceCents ?? p.priceCents) : null });
    return { ...v, addable: !!p && !here && !p.optionGroupIds.length };
  };
  const reward = points?.rewards.find((r) => r.id === rewardId && r.points <= points.balance && !valueOf(r).problem);
  const discountCents = reward ? valueOf(reward).cents : discount ? parseBRL(discount) : 0;
  const feePercent = mode === 'table' && serviceFee ? (storeCfg.serviceFeePercent ?? 0) : 0;
  const serviceFeeCents = feePercent > 0 ? Math.round(((subtotal - Math.min(discountCents, subtotal)) * feePercent) / 100) : 0;
  const extraFeeCents = extraFee ? parseBRL(extraFee) : 0;
  const total = subtotal + fee + serviceFeeCents + extraFeeCents - discountCents;
  // resumo do rodapé: "3 itens · 2× X-Burguer, Coca 2 L"
  const itemCount = lines.reduce((n, l) => n + (l.soldByWeight ? 1 : l.quantity), 0);
  const itemsSummary = lines
    .map((l) => (l.soldByWeight ? `${qtyLabel(l.quantity, true)} ${l.name}` : `${l.quantity > 1 ? `${l.quantity}× ` : ''}${l.name}`))
    .join(', ');

  const term = search.trim();
  /** no balcão, as categorias ficam em ordem alfabética (a ordem do cardápio do cliente não muda) */
  const categories = useMemo(() => [...(menu?.categories ?? [])].sort(byName), [menu]);
  const paidGroups = useMemo(() => paidGroupIds(menu?.optionGroups ?? []), [menu]);
  const products = useMemo(() => {
    return categories
      .filter((c) => term || c.id === categoryId) // só a categoria escolhida; a busca procura em todas
      .map((c) => ({ ...c, products: c.products.filter((p) => !term || hasWords(p.name, term)) }))
      .filter((c) => c.products.length);
  }, [categories, term, categoryId]);

  /** quantas unidades do produto já estão no pedido (selo no cartão da janela de produtos) */
  const qtyOf = (id: string) => lines.reduce((n, l) => n + (l.productId === id || l.pizza?.flavorIds.includes(id) ? (l.soldByWeight ? 1 : l.quantity) : 0), 0);

  function addProduct(p: Product) {
    // complementos ou peso a escolher: abre a ficha do produto
    if (p.openPrice) return setAskPrice({ product: p, value: '' });
    if (p.optionGroupIds.length || p.soldByWeight) return setPicking(p);
    setLines((ls) => {
      const same = ls.find((l) => l.productId === p.id && !l.options.length && !l.notes);
      if (same) return ls.map((l) => (l === same ? { ...l, quantity: l.quantity + 1 } : l));
      return [
        ...ls,
        { key: crypto.randomUUID(), productId: p.id, name: p.name, imageUrl: p.imageUrl, unitPriceCents: p.promoPriceCents ?? p.priceCents, quantity: 1, notes: '', options: [] },
      ];
    });
  }

  function goTo(n: 1 | 2 | 3) {
    setStep(n);
    setError('');
    window.scrollTo(0, 0);
  }

  /** fiado sem dono: leva ao nome do cliente, com a lista aberta */
  function askTabOwner() {
    goTo(2);
    setMatchesOpen(true);
    setTimeout(() => nameInput.current?.querySelector('input')?.focus());
  }

  async function save() {
    setError('');
    const fail = (msg: string, at: 1 | 2 | 3) => {
      if (step !== at) goTo(at);
      setError(msg);
      notify.warning('Falta informação no pedido', msg);
    };
    if (!lines.length) return fail('Adicione pelo menos um produto', 1);
    if (lines.some((l) => l.missing)) return fail(counter && editing ? 'Um item deste pedido saiu do cardápio: peça ao caixa para alterar' : 'Remova os itens que não estão mais no cardápio', 1);
    if (payment === 'tab' && storeCfg.acceptsTab === false && order?.paymentMethod !== 'tab') return fail('Esta loja não habilitou o fiado. Veja como habilitar em Origem e pagamento.', 3);
    if (payment === 'tab' && !tabOwner) {
      askTabOwner();
      return fail(name.trim() ? `No fiado, escolha o cliente: toque em ${name.trim()} na lista ou em Cadastrar` : 'No fiado, escolha o cliente que vai pagar', 2);
    }
    if (mode === 'table' && accountNumber(table)) return fail(`${tabName(table)}: a conta já foi encerrada. Informe o número da mesa.`, 2);
    if (mode === 'table' && !table.trim() && !name.trim()) return fail('Informe a mesa/comanda ou o nome do cliente', 2);
    if (mode === 'delivery' && addr.street.trim().length < 2) return fail('Informe a rua da entrega', 2);
    if (mode === 'delivery' && !addr.neighborhoodId) return fail('Escolha o bairro', 2);
    if (total < 0) return fail('O desconto é maior que o valor do pedido', 3);

    const body = {
      channel: channel === 'catalog' || channel === 'totem' ? 'counter' : channel, // pedido do catálogo ou do totem continua com a origem dele (a API mantém)
      ...(isMarketplace && externalId.trim() ? { externalDisplayId: externalId.trim() } : {}),
      type: mode === 'delivery' ? 'delivery' : mode === 'pickup' ? 'pickup' : 'dine_in',
      ...(mode === 'table' ? { ...(table.trim() ? { tableLabel: cleanTab(table) } : {}), people: people || null, serviceFee, ...(storeCfg.useWaiters ? { waiterId: waiterId || null } : {}) } : {}),
      customer: { ...(name.trim() ? { name: name.trim() } : {}), ...(phone.replace(/\D/g, '') ? { phone } : {}), ...(picked?.id ? { id: picked.id } : picked?.courierId ? { courierId: picked.courierId } : {}) },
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
      ...(reward ? { pointsRewardId: reward.id } : discountCents ? { discountCents } : {}),
      ...(extraFeeCents ? { extraFeeCents } : {}),
      paymentMethod: payment || null,
      ...(payment === 'cash' && changeFor ? { changeForCents: parseBRL(changeFor) } : {}),
      isPaid: !!payment && isPaid,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      items: lines.map((l) => ({
        ...(l.pizza ? { pizza: l.pizza } : { productId: l.productId }),
        quantity: l.quantity,
        ...(l.openPrice ? { priceCents: l.unitPriceCents } : {}),
        ...(l.notes.trim() ? { notes: l.notes.trim() } : {}),
        options: l.options.map((o) => ({ optionId: o.optionId, quantity: o.quantity })),
      })),
      ...(editing ? {} : { startPreparing }),
    };

    setSaving(true);
    try {
      if (editing) await api(`/orders/${order.id}`, { method: 'PUT', json: body, notify: 'Pedido atualizado' });
      else {
        // fora do onCreated?.(…): sem onCreated, o JavaScript nem avaliaria o envio
        const created = await api<OrderDetail>(`/stores/${storeId}/orders`, { method: 'POST', json: body, notify: 'Pedido criado' });
        onCreated?.(created);
      }
      leave();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  /** o cliente sentou e ainda não pediu: a conta abre vazia e a comanda dele pode sair */
  const canOpenEmpty = !editing && !onClose && mode === 'table' && !!table.trim() && !accountNumber(table) && !lines.length && !tabOrder;
  async function openEmpty() {
    setSaving(true);
    setError('');
    try {
      await api(`/stores/${storeId}/tables/open`, { method: 'POST', json: { tableLabel: cleanTab(table), ...(people ? { people } : {}), ...(waiterId ? { waiterId } : {}) }, notify: `Mesa ${cleanTab(table)} aberta` });
      leave();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  if (!menu) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando cardápio…</p>;

  const tabNotice = tabOrder && (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 sm:order-last sm:col-span-2">
      <span>
        <strong>{tabName(tabCode)}</strong> já está aberta: pedido #{tabOrder.number}, {formatBRL(tabOrder.totalCents)}.{editing && ' Use outro número.'}
      </span>
      {!editing && <Button
        type="button"
        onClick={() => {
          sessionStorage.setItem(CARRY_KEY, JSON.stringify({ orderId: tabOrder.id, lines }));
          router.push(`/painel/pedidos/${tabOrder.id}/editar${fromTables() ? '?volta=mesas' : ''}`);
        }}
      >
        Adicionar nesta comanda
      </Button>}
    </div>
  );

  /** terminou de escolher: no pedido novo, segue para o atendimento */
  function closeCatalog() {
    setCatalogOpen(false);
    if (!editing && lines.length) goTo(2);
  }

  /** escolher mais: na tela larga o cardápio já está na primeira etapa */
  function addMore() {
    if (step !== 1) goTo(1);
    if (!wide) setCatalogOpen(true);
  }

  const catalog = (
          <div className={wide ? 'grid h-full min-h-0 grid-cols-[160px_minmax(0,1fr)] gap-4 2xl:grid-cols-[210px_minmax(0,1fr)]' : 'flex min-h-0 flex-col gap-3 sm:grid sm:h-[68dvh] sm:grid-cols-[210px_1fr] sm:gap-4'}>
            {/* categorias: coluna à esquerda (no celular, faixa rolável) */}
            <nav aria-label="Categorias" className="-mx-1 flex shrink-0 gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:thin] sm:mx-0 sm:flex-col sm:overflow-y-auto sm:overflow-x-visible sm:px-0 sm:py-0">
              {categories.map((c) => {
                const active = !term && categoryId === c.id;
                const img = c.imageUrl || c.products.find((p) => p.imageUrl)?.imageUrl;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCategoryId(c.id);
                      setSearch('');
                    }}
                    aria-current={active ? 'true' : undefined}
                    className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-left text-xs transition sm:rounded-xl sm:px-2 sm:py-2 sm:text-sm ${
                      active ? 'bg-selected text-selected-contrast' : 'bg-white text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-50'
                    }`}
                  >
                    {img ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={img} alt="" className="hidden h-9 w-9 shrink-0 rounded-lg object-cover sm:block" />
                    ) : (
                      <span className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold sm:flex ${active ? 'bg-white/15' : 'bg-zinc-100 text-zinc-500'}`}>
                        {c.name[0]}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 sm:line-clamp-2">{c.name}</span>
                    <span className={`hidden text-xs sm:inline ${active ? 'opacity-80' : 'text-zinc-400'}`}>{c.products.length}</span>
                  </button>
                );
              })}
            </nav>
    
            <div className="flex min-h-0 flex-col gap-2">
              {tabNotice || (tabCode && <p role="status" className="text-sm text-zinc-600">Comanda <strong className="text-zinc-900">{tabCode}</strong></p>)}
              <div className="relative">
                <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <Input
                  // no celular o teclado cobriria os produtos: lá a busca espera o toque
                  autoFocus={hasMouse() && (!wide || !order || startAdding)}
                  placeholder="Buscar em todo o cardápio…"
                  value={search}
                  onChange={(e) => {
                    const code = e.target.value.trim();
                    // comanda impressa lida aqui: avisa que a conta já está aberta, sem esperar o Enter
                    if (editing || onClose || mode !== 'table' || !accountNumber(code)) return setSearch(e.target.value);
                    setTable(code);
                    setSearch('');
                  }}
                  onKeyDown={(e) => {
                    // leitor de código de barras com o cursor na busca: o número é da comanda
                    if (e.key !== 'Enter' || editing || onClose || mode !== 'table' || !/^\d{2,}$/.test(term) || products.length) return;
                    setTable(cleanTab(term));
                    setSearch('');
                  }}
                  className="w-full pl-9!"
                />
              </div>
              <div className="flex max-h-[45dvh] min-h-0 flex-col gap-3 overflow-y-auto rounded-xl pr-1 [scrollbar-width:thin] sm:max-h-none sm:flex-1">
                {products.map((c) => (
                  <div key={c.id}>
                    {term && <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">{c.name}</h3>}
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
                    <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2">
                      {c.products.map((p) => (
                        <li key={p.id}>
                          <button
                            onClick={() => (c.kind === 'pizza' ? setPizzaPick({ categoryId: c.id, flavorId: p.id }) : addProduct(p))}
                            className={`flex h-full w-full flex-col overflow-hidden rounded-xl bg-white text-left text-sm shadow-sm ring-1 ring-zinc-200 transition hover:ring-brand ${
                              p.isAvailable ? '' : 'opacity-70'
                            }`}
                          >
                            <span className="relative block aspect-[4/3] w-full bg-zinc-100">
                              {p.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={p.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                              ) : (
                                <span className="flex h-full w-full items-center justify-center bg-brand/10 text-2xl font-bold text-brand">{p.name[0]}</span>
                              )}
                              {qtyOf(p.id) > 0 && <span className="absolute right-1.5 top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-bold text-brand-contrast shadow">{qtyOf(p.id)}</span>}
                              {!p.isAvailable && <span className="absolute left-1.5 top-1.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">Esgotado</span>}
                              {p.isAvailable && p.offToday && <span className="absolute left-1.5 top-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">{saleDaysLabel(p.saleDays)}</span>}
                            </span>
                            <span className="flex flex-1 flex-col gap-0.5 px-2.5 py-2">
                              <span className="line-clamp-2 font-medium leading-tight">{p.name}</span>
                              <span className="mt-auto pt-1 text-zinc-700">
                                {(c.kind === 'pizza' || p.optionGroupIds.some((id) => paidGroups.has(id))) && <span className="text-xs text-zinc-400">a partir de </span>}
                                {p.openPrice ? <span className="font-semibold">Valor na hora</span> : <span className="font-semibold">{formatBRL(p.promoPriceCents ?? p.priceCents)}</span>}
                                {p.soldByWeight && !p.openPrice && <span className="text-zinc-500"> / 100 g</span>}
                              </span>
                              {!p.showInCatalog && <span className="text-xs text-zinc-400">fora do catálogo</span>}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {products.length === 0 && <p className="py-6 text-center text-sm text-zinc-400">{term ? 'Nenhum produto encontrado.' : 'Nenhum produto nesta categoria.'}</p>}
              </div>
            </div>
          </div>
  );

  const itemsCard = (
        <Card
          title="Itens"
          className={wide ? `flex flex-col ${step === 1 ? 'h-full' : `sticky top-4 max-h-[calc(100dvh-16rem)]`}` : undefined}
          actions={!(wide && step === 1) &&
            <Button type="button" className="py-1.5" onClick={addMore}>
              <Plus aria-hidden className="h-4 w-4" /> Adicionar produtos
            </Button>
          }
        >
          <ul ref={itemsList} className={`divide-y divide-zinc-100 ${wide ? '-mr-3 min-h-0 flex-1 overflow-y-auto pr-3 [scrollbar-width:thin]' : ''}`}>
            {lines.map((l) => (
              <li key={l.key} className="flex items-start gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className={`font-medium ${l.missing ? 'text-red-600 line-through' : ''}`}>{l.name}</div>
                  {l.missing && <div className="text-xs text-red-600">Não está mais no cardápio: remova este item</div>}
                  {l.openPrice && (
                    <label className="mt-1 flex items-center gap-1 text-xs text-zinc-600">
                      Valor R$
                      <input
                        inputMode="decimal"
                        disabled={counter && !!l.launched}
                        defaultValue={centsToInput(l.unitPriceCents)}
                        onBlur={(e) => {
                          const v = parseBRL(e.target.value);
                          if (v > 0) setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, unitPriceCents: v } : x)));
                          else e.target.value = centsToInput(l.unitPriceCents);
                        }}
                        className="w-20 rounded border border-zinc-300 px-1.5 py-0.5 text-xs"
                        aria-label={`Valor de ${l.name}`}
                      />
                    </label>
                  )}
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
                  {counter && l.launched && l.soldByWeight ? (
                    <span className="font-medium">{qtyLabel(l.quantity, true)}</span>
                  ) : l.soldByWeight ? (
                    <span className="flex items-center gap-1">
                      <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label={`Tirar ${l.name}`} title="Tirar" className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800">
                        <X aria-hidden className="h-4 w-4" />
                      </button>
                      <GramsInput value={l.quantity} label={`Peso de ${l.name} em gramas`} onChange={(v) => v && setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: v } : x)))} />
                    </span>
                  ) : (
                  <Stepper
                    value={l.quantity}
                    min={counter ? l.launched : 0}
                    onChange={(v) => setLines((ls) => (v <= 0 ? ls.filter((x) => x.key !== l.key) : ls.map((x) => (x.key === l.key ? { ...x, quantity: v } : x))))}
                    label={`Quantidade de ${l.name}`}
                    disableAdd={l.quantity >= 99}
                  />
                  )}
                  <span className="text-xs">{formatBRL(lineTotal(l))}</span>
                </div>
              </li>
            ))}
            {lines.length === 0 && wide && step === 1 && <li className="py-8 text-center text-sm text-zinc-600">Toque nos produtos ao lado para adicionar.</li>}
            {lines.length === 0 && !(wide && step === 1) && (
              <li className="py-2">
                <button
                  type="button"
                  onClick={addMore}
                  className="flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed border-zinc-200 py-8 text-sm text-zinc-500 transition hover:border-brand hover:text-zinc-800"
                >
                  <Plus aria-hidden className="h-6 w-6" />
                  Escolher os produtos do pedido
                </button>
              </li>
            )}
          </ul>
        </Card>
  );

  const STEPS = [
    { id: 1 as const, label: 'Produtos', now: itemCount ? `${itemCount} ${itemCount === 1 ? 'item' : 'itens'}` : 'nenhum ainda' },
    { id: 2 as const, label: 'Atendimento', now: [MODES.find((m) => m.id === mode)!.label + (mode === 'table' && table.trim() ? ` ${cleanTab(table)}` : ''), name.trim()].filter(Boolean).join(' · ') },
    { id: 3 as const, label: counter ? 'Observações' : 'Pagamento', now: counter ? (notes.trim() ? 'com observação' : 'opcional') : payment ? `${PAYMENT_LABEL[payment]}${isPaid ? ', pago' : ''}` : 'na hora de pagar' },
  ];
  // mesa: quase sempre paga no fim, então já lança depois do atendimento
  const canFinish = editing || step === 3 || (step === 2 && (counter || mode === 'table'));

  // rodapé do pedido: itens, valores, total e salvar (largura toda, fixo embaixo, no celular e no computador)
  const summary = (
    <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-6">
      <div className={`min-w-0 md:block md:flex-1 ${error || cashClosed ? '' : 'hidden'}`}>
        <p className="hidden truncate text-sm text-zinc-600 md:block" title={itemsSummary}>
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
        <p className="hidden flex-wrap gap-x-3 text-xs text-zinc-500 md:flex">
          <span>Subtotal {formatBRL(subtotal)}</span>
          {mode === 'delivery' && <span>Entrega {formatBRL(fee)}</span>}
          {discountCents > 0 && <span>Desconto − {formatBRL(discountCents)}</span>}
          {serviceFeeCents > 0 && <span>Taxa de serviço {formatBRL(serviceFeeCents)}</span>}
          {extraFeeCents > 0 && <span>Taxa extra {formatBRL(extraFeeCents)}</span>}
        </p>
        {cashClosed && (
          <p className="mt-1 text-xs text-amber-700">
            O caixa está fechado.{' '}
            <a href={`/painel/caixa?loja=${storeId}`} className="font-medium underline">
              Abrir o caixa
            </a>
            <span className="hidden md:inline"> (o pedido entra no caixa de hoje quando ele for aberto).</span>
          </p>
        )}
        {error && (
          <div className="mt-2">
            <Alert>{error}</Alert>
          </div>
        )}
      </div>
      <div className="flex items-center gap-3">
        <div className="mr-auto md:mr-0 md:text-right">
          <div className="text-xs text-zinc-500">
            Total
            {itemCount > 0 && <span className="md:hidden"> · {itemCount} {itemCount === 1 ? 'item' : 'itens'}</span>}
          </div>
          <div className="text-xl font-semibold tabular-nums">{formatBRL(Math.max(total, 0))}</div>
        </div>
        <Button variant="ghost" className="whitespace-nowrap px-3" onClick={leave}>
          Cancelar
        </Button>
        {canOpenEmpty && (
          <Button variant="ghost" disabled={saving} onClick={openEmpty} className="whitespace-nowrap px-3">
            Abrir mesa sem itens
          </Button>
        )}
        {canFinish ? (
          <Button disabled={saving} onClick={save} className="whitespace-nowrap px-5">
            {saving ? 'Salvando…' : editing ? 'Salvar alterações' : 'Lançar pedido'}
          </Button>
        ) : (
          <Button onClick={() => goTo(step === 1 ? 2 : 3)} className="whitespace-nowrap px-5">
            Continuar
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className={`flex flex-col gap-4 tight:gap-3 [&_:is(input,select,textarea)]:scroll-mb-36 ${error ? 'pb-44 md:pb-28' : wide ? 'pb-20' : 'pb-24'}`}>
      <nav aria-label="Etapas do pedido" className="grid grid-cols-3 gap-1 rounded-xl bg-white p-1 ring-1 ring-zinc-200">
        {STEPS.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => goTo(x.id)}
            aria-current={step === x.id ? 'step' : undefined}
            className={`flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors sm:px-3 ${step === x.id ? 'bg-selected text-selected-contrast' : 'text-zinc-800 hover:bg-zinc-100'}`}
          >
            <span aria-hidden className={`hidden h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold sm:flex ${step === x.id ? 'bg-white text-zinc-900' : 'bg-zinc-200 text-zinc-800'}`}>
              {x.id}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{x.label}</span>
              <span className={`block truncate text-xs ${step === x.id ? 'opacity-80' : 'text-zinc-600'}`}>{x.now}</span>
            </span>
          </button>
        ))}
      </nav>

      <div
        className={
          wide
            ? `grid grid-cols-[minmax(0,1fr)_20rem] gap-4 2xl:grid-cols-[minmax(0,1fr)_26rem] ${step === 1 ? 'grid-rows-[minmax(0,1fr)] h-[calc(100dvh-18rem-var(--faixa,0px))] min-h-80 low:h-[calc(100dvh-16rem-var(--faixa,0px))]' : 'items-start'}`
            : ''
        }
      >
        {step === 1 && (wide ? <section aria-label="Cardápio" className="min-h-0">{catalog}</section> : itemsCard)}

        {step === 2 && (
        <Card title="Atendimento" className="tight:p-3 tight:[&>header]:hidden">
          <div className="flex flex-col gap-4 tight:gap-3">
            {!(counter && editing) && <ModeSelector
                value={mode}
                onChange={(m) => {
                  setMode(m);
                  setError('');
                }}
              />}
            {mode === 'table' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Mesa ou comanda (opcional)">
                  <div>
                    <Input autoFocus={!table && hasMouse()} value={table} onChange={(e) => setTable(e.target.value)} onBlur={() => setTable(cleanTab)} onKeyDown={(e) => e.key === 'Enter' && setTable(cleanTab)} placeholder="Digite ou leia o código" inputMode="numeric" className="w-full" />
                  </div>
                </Field>
                <div className="flex flex-col gap-1 text-sm">
                  <span className="font-medium text-zinc-700">Pessoas na mesa (opcional)</span>
                  <PeopleStepper value={people} onChange={setPeople} />
                </div>
                {tabNotice}
                {storeCfg.useWaiters && (
                  <Field label="Garçom">
                    <Select value={waiterId} onChange={(e) => setWaiterId(e.target.value)}>
                      <option value="">Sem garçom</option>
                      {waiters.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                      {/* garçom desativado depois do pedido */}
                      {order?.waiterId && !waiters.some((w) => w.id === order.waiterId) && <option value={order.waiterId}>{order.waiterName ?? 'Garçom'}</option>}
                    </Select>
                  </Field>
                )}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="WhatsApp do cliente" className="tight:[&>span.text-xs]:hidden" hint="Com o número, buscamos o cadastro e os pedidos anteriores.">
                <div className="relative">
                  <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <Input type="tel" value={phone} onChange={(e) => {
                      setPhone(e.target.value);
                      setPicked(null);
                    }} placeholder="(11) 90000-0000" className="w-full pl-9!" />
                </div>
              </Field>
              <Field className={payment === 'tab' ? undefined : 'tight:[&>span.text-xs]:hidden'} label={payment === 'tab' ? 'Quem vai pagar o fiado' : mode === 'delivery' ? 'Nome do cliente' : 'Nome do cliente (opcional)'}
                hint={payment === 'tab' ? tabOwner ? '✓ Cliente escolhido.' : 'Obrigatório: digite e escolha a pessoa na lista.' : 'Ou digite o nome para achar quem já pediu.'}
             >
                <div className="relative" ref={nameInput}>
                  <Input
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setNameQuery(e.target.value);
                      setPicked(null);
                      setMatchesOpen(true);
                    }}
                    onFocus={() => setMatchesOpen(true)}
                    onBlur={(e) => {
                      const input = e.currentTarget;
                      // o aviso de "escolha o cliente" devolve o foco: aí a lista continua aberta
                      setTimeout(() => document.activeElement !== input && setMatchesOpen(false), 150);
                    }}
                    onKeyDown={(e) => e.key === 'Escape' && setMatchesOpen(false)}
                    autoComplete="off"
                    role="combobox"
                    aria-expanded={matchesOpen && (matches.length > 0 || offerNew)}
                    aria-controls="clientes-pelo-nome"
                    className="w-full"
                  />
                  {matchesOpen && (matches.length > 0 || offerNew) && (
                    <ul
                      id="clientes-pelo-nome"
                      role="listbox"
                      className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl bg-white p-1 shadow-lg ring-1 ring-zinc-200"
                    >
                      {matches.map((c) => (
                        <li key={c.id ?? c.courierId} role="option" aria-selected={false}>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => pickCustomer(c)}
                            className="flex w-full flex-col items-start rounded-lg px-3 py-2 text-left hover:bg-zinc-100"
                          >
                            <span className="text-sm font-medium text-zinc-900">
                              {c.name}
                              {c.kind !== 'customer' && <span className="font-normal text-zinc-500"> · {KIND_LABEL[c.kind]}</span>}
                            </span>
                            <span className="text-xs text-zinc-500">
                              {c.phone ? `${formatPhone(c.phone)} · ` : ''}
                              {c.ordersCount} {c.ordersCount === 1 ? 'pedido' : 'pedidos'}
                              {c.lastOrderAt ? ` · último ${since(c.lastOrderAt)}` : ''}
                              {c.openCents ? ` · deve ${formatBRL(c.openCents)}` : ''}
                            </span>
                          </button>
                        </li>
                      ))}
                      {offerNew && (
                        <li role="option" aria-selected={false}>
                          <NewPersonRow
                            name={name.trim()}
                            onPick={() => {
                              setPicked({ isNew: true });
                              setMatchesOpen(false);
                            }}
                          />
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              </Field>
            </div>
            <CustomerInfo state={lookup} onUseAddress={applyAddress} showAddresses={mode === 'delivery'} current={addr} />
            {points && points.rewards.length > 0 && (
              <PointsOption
                balance={points.balance}
                rewards={points.rewards}
                selected={reward?.id ?? ''}
                value={valueOf}
                onPick={(r) => {
                  setRewardId(r?.id ?? '');
                  const p = r && valueOf(r).addable ? productOf(r) : undefined;
                  if (p) addProduct(p);
                }}
              />
            )}
            {mode === 'delivery' && lastAddress && sameAddress(lastAddress, addr) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
                <span className="min-w-0 flex-1">
                  <strong>Endereço do último pedido.</strong> Pergunte ao cliente se hoje é para entregar aí.
                </span>
                <button type="button" onClick={() => setLastAddress(null)} className="rounded-md bg-white px-2.5 py-1 font-medium ring-1 ring-amber-300 hover:bg-amber-100">
                  Confirmado
                </button>
              </div>
            )}
            {mode === 'delivery' && (
              <div className="grid grid-cols-6 gap-3">
                <Field label="Rua" className={wide ? 'col-span-3' : 'col-span-4'}>
                  <Input value={addr.street} onChange={(e) => setAddr({ ...addr, street: e.target.value })} />
                </Field>
                <Field label="Número" className={wide ? 'col-span-1' : 'col-span-2'}>
                  <Input value={addr.number} placeholder="s/n" onChange={(e) => setAddr({ ...addr, number: e.target.value })} />
                </Field>
                {!addr.zipCode.trim() && (
                  <StreetSearch
                    street={addr.street}
                    city={storeCfg.city}
                    state={storeCfg.state}
                    onPick={(s) => {
                      const match = hoods.find((h) => fold(h.name.trim()) === fold(s.neighborhood.trim()));
                      setAddr((a) => ({ ...a, zipCode: s.zipCode, street: s.street, neighborhoodId: match?.id ?? a.neighborhoodId }));
                    }}
                  />
                )}
                <Field label="Complemento" className={wide ? 'col-span-2' : 'col-span-3'}>
                  <Input value={addr.complement} onChange={(e) => setAddr({ ...addr, complement: e.target.value })} />
                </Field>
                <Field label="CEP" className={wide ? 'col-span-1' : 'col-span-3'}>
                  <Input value={addr.zipCode} onChange={(e) => setAddr({ ...addr, zipCode: e.target.value })} />
                </Field>
                <Field label="Bairro" className={wide ? 'col-span-2' : 'col-span-6'}>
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
                <Field label="Referência" className={wide ? 'col-span-2' : 'col-span-4'}>
                  <Input value={addr.reference} onChange={(e) => setAddr({ ...addr, reference: e.target.value })} />
                </Field>
                <Field label="Taxa (R$)" className={wide ? 'col-span-1' : 'col-span-2'} hint={feeOverride === null ? 'do bairro' : 'manual'}>
                  <Input
                    inputMode="decimal"
                    disabled={counter}
                    value={feeOverride ?? centsToInput(hood?.feeCents ?? 0)}
                    onChange={(e) => setFeeOverride(e.target.value)}
                  />
                </Field>
              </div>
            )}
          </div>
        </Card>
        )}

        {step === 3 && (
        <Card title={counter ? 'Preparo e observações' : 'Origem e pagamento'}>
          <div className="flex flex-col gap-4">
            {counter && <p className="text-sm text-zinc-600">O pagamento é feito no caixa.{editing ? ' Você pode somar itens; para tirar ou trocar um item já lançado, peça ao caixa.' : ''}</p>}
            {!counter && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Origem do pedido">
                {channel === 'catalog' || channel === 'totem' ? (
                  <Input value={channel === 'totem' ? 'Totem' : 'Catálogo online'} disabled />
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
                    const p = e.target.value as Payment | '';
                    setPayment(p);
                    if (p === 'marketplace' || p === 'online') setIsPaid(true);
                  }}
                >
                  <option value="">Na hora de pagar</option>
                  {PAYMENTS.map((p) => (
                    <option key={p} value={p}>
                      {PAYMENT_LABEL[p]}
                      {p === 'tab' && storeCfg.acceptsTab === false ? ' (desligado)' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              {payment === 'cash' && (
                <Field label="Troco para (R$)">
                  <Input inputMode="decimal" value={changeFor} onChange={(e) => setChangeFor(e.target.value)} placeholder="opcional" />
                  {parseBRL(changeFor) > 0 && (
                    <span role="status" className={`text-xs font-medium ${parseBRL(changeFor) < total ? 'text-amber-800' : 'text-emerald-800'}`}>
                      {parseBRL(changeFor) < total ? `Faltam ${formatBRL(total - parseBRL(changeFor))}` : `Levar ${formatBRL(parseBRL(changeFor) - total)} de troco`}
                    </span>
                  )}
                </Field>
              )}
              <Field label="Desconto (R$)" hint={reward ? 'Do prêmio trocado por pontos.' : usedPoints ? `Trocado por ${order.pointsUsed} pontos. Apagar devolve os pontos ao cliente.` : undefined}>
                <Input inputMode="decimal" disabled={!!reward} value={reward ? centsToInput(discountCents) : discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0,00" />
              </Field>
              <Field label="Taxa extra (R$)" hint="Opcional. Soma no total (ex.: taxa de outra plataforma).">
                <Input inputMode="decimal" value={extraFee} onChange={(e) => setExtraFee(e.target.value)} placeholder="0,00" />
              </Field>
            </div>
            )}
            <div className="flex flex-wrap gap-5">
              {counter ? null : payment === 'tab' && storeCfg.acceptsTab === false && order?.paymentMethod !== 'tab' ? (
                <TabOff storeId={storeId} onTurnedOn={() => setStoreCfg((c) => ({ ...c, acceptsTab: true }))} />
              ) : payment === 'tab' ? (
                <span className="text-sm text-amber-800">
                  Fiado: entra na conta de {name.trim() || 'quem vai pagar'} até receber em Clientes e fiado.
                  {!tabOwner && (
                    <button type="button" onClick={askTabOwner} className="ml-1 font-medium underline underline-offset-2">
                      Escolher o cliente
                    </button>
                  )}
                </span>
              ) : !payment ? (
                <span className="text-sm text-zinc-600">A forma de pagamento é escolhida quando o cliente pagar (obrigatória para concluir).</span>
              ) : (
                <Checkbox label="Já está pago" checked={isPaid} onChange={(e) => setIsPaid(e.target.checked)} />
              )}
              {!counter && mode === 'table' && storeCfg.serviceFeePercent != null && (
                <Checkbox
                  label={`Cobrar taxa de serviço (${String(storeCfg.serviceFeePercent).replace('.', ',')}%)`}
                  checked={serviceFee}
                  onChange={(e) => setServiceFee(e.target.checked)}
                />
              )}
              {!editing && (
                <Checkbox label="Enviar direto para preparo" checked={startPreparing} onChange={(e) => setStartPreparing(e.target.checked)} />
              )}
            </div>
            <Field label="Observações do pedido">
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
            </Field>
          </div>
        </Card>
        )}
        {wide && itemsCard}
      </div>

        {/* rodapé fixo na largura da página (ao lado do menu lateral); a página tem folga embaixo para nada ficar escondido */}
        <div className={`fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 px-4 py-3 tight:py-2 shadow-[0_-6px_16px_rgba(0,0,0,0.08)] backdrop-blur ${embedded ? '' : 'md:left-60'} md:px-8`}>
          {summary}
        </div>

      {/* escolha dos produtos: janela grande com as categorias à esquerda */}
      {catalogOpen && !wide && (
        <Modal
          title="Escolher produtos"
          huge
          onClose={() => setCatalogOpen(false)}
          footer={
            <div className="flex w-full items-center gap-3">
              <span className="mr-auto truncate text-sm text-zinc-600">
                {itemCount ? <><strong className="text-zinc-900">{itemCount} {itemCount === 1 ? 'item' : 'itens'}</strong> · {formatBRL(subtotal)}</> : 'Toque nos produtos para adicionar.'}
              </span>
              {canOpenEmpty && (
                <Button type="button" variant="ghost" disabled={saving} onClick={openEmpty}>
                  Abrir mesa sem itens
                </Button>
              )}
              <Button type="button" onClick={closeCatalog}>{!editing && lines.length ? 'Continuar' : 'Concluir'}</Button>
            </div>
          }
        >
          {catalog}
        </Modal>
      )}

      {pizzaPick && (
        <MenuPizzaSheet
          menu={menu}
          pick={pizzaPick}
          allowUnavailable
          onClose={() => setPizzaPick(null)}
          onAdd={(line) => {
            setLines((ls) => [...ls, { ...line, key: crypto.randomUUID() }]);
            setPizzaPick(null);
          }}
        />
      )}

      {picking && (
        <ProductSheet
          product={picking}
          groups={picking.optionGroupIds.map((id) => menu.optionGroups.find((g) => g.id === id)).filter((g): g is NonNullable<typeof g> => !!g)}
          canOrder
          allowUnavailable
          weightInput={(w) => <GramsInput {...w} label="Peso em gramas" autoFocus />}
          onClose={() => setPicking(null)}
          onAdd={(line) => {
            setLines((ls) => [...ls, { ...line, key: crypto.randomUUID() }]);
            setPicking(null);
          }}
        />
      )}
      {/* depois da janela de produtos, para ficar por cima dela */}
      {askPrice && (
        <Modal
          title={`Valor de ${askPrice.product.name}`}
          onClose={() => setAskPrice(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setAskPrice(null)}>
                Cancelar
              </Button>
              <Button
                disabled={parseBRL(askPrice.value) <= 0}
                onClick={() => {
                  const p = askPrice.product;
                  const v = parseBRL(askPrice.value);
                  setLines((ls) => [...ls, { key: crypto.randomUUID(), productId: p.id, name: p.name, imageUrl: p.imageUrl, unitPriceCents: v, quantity: 1, notes: '', options: [], openPrice: true }]);
                  setAskPrice(null);
                }}
              >
                Adicionar
              </Button>
            </>
          }
        >
          <Field label="Valor (R$)" hint="Ex.: o valor da balança no self-service">
            <Input autoFocus inputMode="decimal" placeholder="0,00" value={askPrice.value} onChange={(e) => setAskPrice({ ...askPrice, value: e.target.value })} />
          </Field>
        </Modal>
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
              className={`relative z-10 flex flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-sm tight:gap-0.5 tight:py-1 tight:text-xs font-medium transition-colors ${
                active ? 'text-zinc-900' : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <span
                className={`flex h-9 w-9 tight:h-7 tight:w-7 items-center justify-center rounded-full transition-colors [&_svg]:h-5 [&_svg]:w-5 tight:[&_svg]:h-4 tight:[&_svg]:w-4 ${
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
      <p className="text-center text-xs text-zinc-500 tight:hidden">{MODES[index].hint}</p>
    </div>
  );
}

// ------------------------------------------------------------ cliente pelo WhatsApp

interface LookupAddress {
  zipCode: string | null;
  street: string;
  number: string;
  complement: string | null;
  reference: string | null;
  neighborhood: string;
}
interface CustomerLookup {
  found: boolean;
  name: string | null;
  ordersCount: number;
  cancelledCount: number;
  totalSpentCents: number;
  lastOrderAt: string | null;
  addresses: LookupAddress[];
  /** null = a marca não usa pontos */
  points: { balance: number; rewards: PointsReward[] } | null;
}
type LookupState ={ status: 'idle' } | { status: 'loading' } | { status: 'done'; customer: CustomerLookup };
type AddrForm = { zipCode: string; street: string; number: string; complement: string; reference: string; neighborhoodId: string; neighborhoodName: string };

/** Endereço de um pedido anterior nos campos do formulário (bairro casado pelo nome; senão, "outro"). */
function addressFields(a: LookupAddress, hoods: Neighborhood[], cur: AddrForm): AddrForm {
  const match = hoods.find((h) => h.name.toLowerCase() === a.neighborhood.toLowerCase());
  return {
    ...cur,
    zipCode: a.zipCode ?? '',
    street: a.street,
    number: a.number,
    complement: a.complement ?? '',
    reference: a.reference ?? '',
    neighborhoodId: match ? match.id : a.neighborhood ? 'other' : '',
    neighborhoodName: match ? match.name : a.neighborhood,
  };
}

const sameAddress = (a: LookupAddress, f: AddrForm) =>
  a.street.trim().toLowerCase() === f.street.trim().toLowerCase() && a.number.trim() === f.number.trim() && (a.complement ?? '').trim() === f.complement.trim();

/** "hoje", "ontem", "há 5 dias", "há 3 meses" */
function since(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'hoje';
  if (days === 1) return 'ontem';
  if (days < 45) return `há ${days} dias`;
  const months = Math.round(days / 30);
  return months < 12 ? `há ${months} ${months === 1 ? 'mês' : 'meses'}` : `há mais de 1 ano`;
}

/** Resumo do cliente achado pelo WhatsApp e os últimos endereços para usar com um toque. */
function CustomerInfo({ state, onUseAddress, showAddresses, current }: { state: LookupState; onUseAddress: (a: LookupAddress) => void; showAddresses: boolean; current: AddrForm }) {
  if (state.status === 'idle') return null;
  if (state.status === 'loading') return <p className="-mt-2 text-xs text-zinc-500">Buscando cliente…</p>;
  const c = state.customer;
  if (!c.found || (!c.ordersCount && !c.cancelledCount)) {
    return <p className="-mt-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">Cliente novo: primeiro pedido com este número.</p>;
  }
  return (
    <div className="-mt-2 flex flex-col gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-950 ring-1 ring-emerald-100">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <strong>{c.name}</strong>
        <span>
          {c.ordersCount} {c.ordersCount === 1 ? 'pedido' : 'pedidos'}
          {c.lastOrderAt && <span className="text-emerald-800"> · último {since(c.lastOrderAt)}</span>}
        </span>
        {c.totalSpentCents > 0 && <span className="text-emerald-800">· gastou {formatBRL(c.totalSpentCents)}</span>}
        {c.cancelledCount > 0 && <span className="text-amber-800">· {c.cancelledCount} cancelado{c.cancelledCount === 1 ? '' : 's'}</span>}
      </div>
      {showAddresses && c.addresses.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-emerald-800">Endereços usados (toque para usar):</span>
          <div className="flex flex-wrap gap-1.5">
            {c.addresses.map((a, i) => {
              const using = sameAddress(a, current);
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => onUseAddress(a)}
                  className={`rounded-lg px-2.5 py-1 text-left text-xs ring-1 transition ${using ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-white text-zinc-700 ring-emerald-200 hover:ring-emerald-500'}`}
                >
                  {a.street}, {a.number}
                  {a.complement ? ` (${a.complement})` : ''} – {a.neighborhood}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

