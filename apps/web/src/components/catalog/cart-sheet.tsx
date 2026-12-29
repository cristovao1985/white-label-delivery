'use client';

import { useRouter } from 'next/navigation';
import { StreetSearch, type FoundStreet } from '@/components/street-search';
import { neighborhoodFromOrders, savedNeighborhood } from '@/lib/saved-neighborhood';
import { fold } from '@/lib/text';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Check, ChevronLeft, MapPin } from 'lucide-react';
import { formatBRL, parseBRL } from '@/lib/api';
import { lineTotal, optionSummary, savedCustomer, type useCart } from '@/lib/cart';
import { MAX_WEIGHT_UNITS, weightLabel } from '@/lib/weight';
import { PUBLIC_API_URL, type LoyaltyStatus, type PublicMenu, type PublicProduct } from '@/lib/catalog';
import { PAYMENT_LABELS, storePayments, type StorePayment } from '@/lib/payments';
import { myOrders, summarize } from '@/lib/my-orders';
import { couponDiscount, couponProblem, type AppliedCoupon } from '@/lib/coupons';
import { CouponField } from './coupon-field';
import { Stepper } from './product-sheet';
import { MyLocationButton, metersFromAddress, type CustomerLocation, type FoundAddress } from './my-location';
import { Sheet } from './sheet';
import { LoyaltyCheckout } from './loyalty';
import { PointsCheckout } from './points';
import { rewardValue, type PointsReward } from '@/lib/points';
import { SchedulePicker } from './schedule-picker';
import { Upsell, pickSuggestions } from './upsell';
import { currentSource } from '@/lib/order-source';
import { whatsappNumber } from '@/lib/whatsapp';
import { askPushOnOrder } from '@/lib/push';

type OrderType = 'delivery' | 'pickup' | 'dine_in';
type Step = 'cart' | 'dados' | 'entrega' | 'pagamento';
interface CustomerLookup {
  name: string | null;
  neighborhoodId: string | null;
  loyalty: LoyaltyStatus | null;
  /** saldo do programa de pontos (null = a marca não usa) */
  pointsBalance: number | null;
}
const STEPS = [
  ['dados', 'Seus dados'],
  ['entrega', 'Entrega'],
  ['pagamento', 'Pagamento'],
] as const;

/** a partir daqui o aviso diz que a pessoa parece estar longe (o mapa pode errar algumas quadras) */
const FAR_M = 1000;

const inputCls = 'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand';

/** só os dígitos do número daqui: tira o +55 de quem colou e o 0 de quem digita 087 */
const localDigits = (v: string) => {
  const d = v.replace(/\D/g, '');
  return (d.length > 11 && d.startsWith('55') ? d.slice(2) : d).replace(/^0+/, '').slice(0, 11);
};

function maskPhone(v: string) {
  const d = localDigits(v);
  // começou pelo 9: pode ser o número sem o DDD (completamos ao sair do campo)
  if (d.length <= 9 && d.startsWith('9')) return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Número sem DDD (8 ou 9 dígitos): completa com o da loja, que é a cidade de quase todo cliente. */
function withAreaCode(phone: string, area: string) {
  const d = localDigits(phone);
  return area && (d.length === 8 || d.length === 9) ? maskPhone(area + d) : maskPhone(phone);
}

export function CartSheet({
  menu,
  cart,
  tenantKey,
  base,
  onClose,
  onOpenProduct,
}: {
  menu: PublicMenu;
  cart: ReturnType<typeof useCart>;
  tenantKey: string;
  base: string;
  onClose: () => void;
  /** "Peça também" de produto com escolha obrigatória: abre a ficha dele */
  onOpenProduct: (p: PublicProduct) => void;
}) {
  const { store, neighborhoods } = menu;
  const router = useRouter();
  // sacola → 1. seus dados → 2. entrega → 3. pagamento (um assunto por tela, sem rolar muito)
  const [step, setStep] = useState<Step>('cart');
  const go = (s: Step) => {
    setError('');
    setStep(s);
    // cada passo começa do topo
    document.querySelector('[role=dialog]')?.scrollTo({ top: 0 });
  };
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
    neighborhoodId: savedNeighborhood(saved, neighborhoods)?.id ?? '',
    tableLabel: '',
    notes: '',
  });
  const payments = storePayments(store);
  const [payment, setPayment] = useState<StorePayment | ''>(payments.length === 1 ? payments[0] : '');
  /** vale-refeição: qual bandeira (o entregador leva a maquininha certa) */
  const brands = store.voucherBrands ?? [];
  const [brand, setBrand] = useState(brands.length === 1 ? brands[0] : '');
  const [changeFor, setChangeFor] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  /** trava o toque duplo no Fazer pedido (a tela só atualiza depois) */
  const busy = useRef(false);
  /** pedido gravado: mostra a confirmação enquanto a página de acompanhamento abre */
  const [sentUrl, setSentUrl] = useState('');
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  const [couponError, setCouponError] = useState('');
  /** GPS do cliente ("estou no endereço de entrega"): só neste pedido, não fica salvo */
  const [location, setLocation] = useState<CustomerLocation | null>(null);
  // endereço lembrado do último pedido: quem pede fora de casa esquece de trocar, então perguntamos uma vez
  const [askAddress, setAskAddress] = useState(false);
  const [awayM, setAwayM] = useState<number | null>(null);
  const [confirmed, setConfirmed] = useState('');
  const placeKey = [form.street, form.number, form.neighborhoodId].map((v) => v.trim().toLowerCase()).join('|');
  // sem o bairro: ele muda de loja para loja, e o endereço lembrado vale em todas
  const same = (a: string, b?: string) => a.trim().toLowerCase() === (b ?? '').trim().toLowerCase();
  const remembered = !!saved.street && same(form.street, saved.street) && same(form.number, saved.number);
  const streetInput = useRef<HTMLInputElement>(null);
  // sugestões calculadas ao abrir a sacola (não somem ao adicionar, para o cliente ver o ✓)
  const [suggestions] = useState(() => pickSuggestions(menu, cart.lines));
  // agendamento: loja fechada agora só aceita agendado
  const canSchedule = !!store.acceptsScheduled;
  const [when, setWhen] = useState<'now' | 'later'>(store.isOpenNow ? 'now' : 'later');
  const [slot, setSlot] = useState({ at: '', label: '' });
  // celular digitado: busca nome, bairro do último pedido e selos do cartão fidelidade
  const areaCode = whatsappNumber(store.phone)?.slice(2, 4) ?? '';
  const [fieldError, setFieldError] = useState<{ phone?: string; name?: string }>({});
  const phoneInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const phoneDigits = form.phone.replace(/\D/g, '');
  const [lookup, setLookup] = useState<({ phone: string } & CustomerLookup) | null>(null);
  const [useReward, setUseReward] = useState(false);
  /** prêmio do programa de pontos escolhido */
  const [pointsReward, setPointsReward] = useState('');
  useEffect(() => {
    if (phoneDigits.length < 10) return;
    let alive = true;
    const t = setTimeout(() => {
      fetch(`${PUBLIC_API_URL}/public/catalog/${tenantKey}/stores/${store.slug}/customer`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: phoneDigits }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: CustomerLookup | null) => {
          if (!alive || !d) return;
          setLookup({ phone: phoneDigits, ...d });
          // completa só o que está vazio (o que o cliente digitou vale mais)
          setForm((f) => ({
            ...f,
            name: f.name.trim() ? f.name : (d.name ?? ''),
            neighborhoodId: f.neighborhoodId || (d.neighborhoodId && neighborhoods.some((n) => n.id === d.neighborhoodId) ? d.neighborhoodId : ''),
          }));
        })
        .catch(() => {});
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [phoneDigits, tenantKey, store.slug, neighborhoods]);
  // endereço lembrado sem o nome do bairro (salvo antes desta versão): completa pelos últimos pedidos do aparelho
  useEffect(() => {
    if (savedNeighborhood(saved, neighborhoods)) return;
    let alive = true;
    neighborhoodFromOrders(saved, neighborhoods).then((n) => {
      if (alive && n) setForm((f) => (f.neighborhoodId || f.street !== saved.street ? f : { ...f, neighborhoodId: n.id }));
    });
    return () => {
      alive = false;
    };
  }, [saved, neighborhoods]);
  const found = lookup?.phone === phoneDigits ? lookup : null;
  const loyaltyStatus = found?.loyalty ?? null;
  const rewardOn = useReward && !!loyaltyStatus?.available && !coupon;

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setError(''); // está corrigindo: o aviso já cumpriu o papel
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  const hood = type === 'delivery' ? neighborhoods.find((n) => n.id === form.neighborhoodId) : undefined;
  const fee = hood?.feeCents ?? 0;
  // cupom: recalculado aqui quando o pedido muda; a API confere de novo ao gravar
  const couponIssue = coupon ? couponProblem(coupon, cart.subtotalCents, fee, type) : null;
  const otherDiscount = coupon && !couponIssue ? couponDiscount(coupon, cart.subtotalCents, fee) : rewardOn ? Math.min(loyaltyStatus!.rewardCents, cart.subtotalCents) : 0;
  // pontos: o prêmio escolhido vale enquanto couber no pedido (a API confere saldo e valor ao gravar)
  const rules = menu.points ?? null;
  const balance = rules && found ? (found.pointsBalance ?? null) : null;
  const productOf = (r: PointsReward) => menu.categories.flatMap((c) => c.products).find((p) => p.id === r.productId);
  const valueOf = (r: PointsReward) => {
    const p = r.productId ? productOf(r) : undefined;
    const inCart = !!p && cart.lines.some((l) => l.productId === p.id);
    const v = rewardValue(r, { subtotalCents: cart.subtotalCents, feeCents: fee, delivery: type === 'delivery', productPriceCents: p && inCart ? (p.promoPriceCents ?? p.priceCents) : null });
    // sem escolha obrigatória, o toque no prêmio já coloca na sacola
    return { ...v, addable: !!p && !inCart && !p.optionGroupIds.some((id) => (menu.optionGroups.find((g) => g.id === id)?.minSelect ?? 0) > 0) };
  };
  const picked = !coupon && balance !== null ? rules?.rewards.find((r) => r.id === pointsReward && r.points <= balance && !valueOf(r).problem) : undefined;
  const pointsCents = picked ? valueOf(picked).cents : 0;
  const discount = picked ? pointsCents : otherDiscount;
  const total = cart.subtotalCents + fee - discount;
  const onProducts = picked?.kind === 'free_delivery' || (!picked && coupon?.type === 'free_delivery') ? 0 : discount;
  const willEarn = rules ? Math.floor((Math.max(0, cart.subtotalCents - onProducts) * rules.pointsPerReal) / 100) : 0;
  function pickReward(r: PointsReward | null) {
    setPointsReward(r?.id ?? '');
    if (!r) return;
    const p = productOf(r);
    if (p && valueOf(r).addable) cart.add({ productId: p.id, name: p.name, imageUrl: p.imageUrl, unitPriceCents: p.promoPriceCents ?? p.priceCents, quantity: 1, notes: '', options: [] });
    // pontos e cupom não se somam
    setCoupon(null);
    setCouponError('');
  }
  const minOrder = type === 'delivery' ? (hood?.minOrderCents ?? store.minOrderCents) : store.minOrderCents;
  // o produto que sai de graça não ajuda a chegar no mínimo
  const belowMin = cart.subtotalCents - (picked?.kind === 'product' ? pointsCents : 0) < minOrder;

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

  /** Rua escolhida na busca do CEP; o bairro só muda se a loja entrega nele */
  function pickStreet(s: FoundStreet) {
    const match = neighborhoods.find((n) => fold(n.name.trim()) === fold(s.neighborhood.trim()));
    setForm((f) => ({ ...f, zipCode: s.zipCode, street: s.street, neighborhoodId: match?.id ?? f.neighborhoodId }));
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
    if (busy.current || sentUrl || !cart.lines.length) return;
    setError('');
    if (type === 'delivery' && !form.neighborhoodId) return setError('Escolha o seu bairro');
    if (!payment) return setError('Escolha como você vai pagar');
    if (payment === 'voucher' && brands.length > 0 && !brand) return setError('Escolha a bandeira do seu vale');
    const changeForCents = payment === 'cash' && changeFor.trim() ? parseBRL(changeFor) : undefined;
    if (changeForCents !== undefined && changeForCents <= total) return setError(`O troco precisa ser para um valor maior que ${formatBRL(total)}. Se não precisa de troco, deixe em branco.`);
    if (when === 'later' && !slot.at) return setError('Escolha o dia e o horário do agendamento');

    // aproveita o toque em enviar para pedir a permissão dos avisos do pedido
    askPushOnOrder();
    busy.current = true;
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
        ...(payment === 'voucher' && brand ? { paymentBrand: brand } : {}),
        ...(changeForCents !== undefined ? { changeForCents } : {}),
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
        items: cart.lines.map((l) => ({
          ...(l.pizza ? { pizza: l.pizza } : { productId: l.productId }),
          quantity: l.quantity,
          ...(l.notes.trim() ? { notes: l.notes.trim() } : {}),
          options: l.options.map((o) => ({ optionId: o.optionId, quantity: o.quantity })),
        })),
        ...(coupon && !couponIssue ? { couponCode: coupon.code } : {}),
        ...(picked ? { pointsRewardId: picked.id } : {}),
        ...(rewardOn ? { useLoyaltyReward: true } : {}),
        ...(when === 'later' && slot.at ? { scheduledFor: slot.at } : {}),
        ...(currentSource(tenantKey) ? { source: currentSource(tenantKey) } : {}),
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
        // pontos recusados ao gravar (ex.: usados em outro aparelho)
        if (data.field === 'points') {
          setPointsReward('');
          setError(`${msg}. Tiramos o prêmio: confira o total e envie de novo.`);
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
          ? { zipCode: form.zipCode, street: form.street, number: form.number, complement: form.complement, reference: form.reference, neighborhoodId: form.neighborhoodId, neighborhoodName: hood?.name, neighborhoodCity: hood?.city }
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
        summary: summarize(cart.lines.map((l) => ({ quantity: l.quantity, soldByWeight: l.soldByWeight, name: l.flavorNames?.length ? `${l.name} (${l.flavorNames.join(', ')})` : l.name }))),
        lines: cart.lines,
      });
      const url = `${base}/pedido/${data.id}?novo=1`;
      setSentUrl(url);
      cart.clear();
      router.push(url);
    } catch {
      setError('Sem conexão. Verifique sua internet e tente de novo.');
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  // sacola esvaziada no meio do caminho (ex.: em outra aba): volta para a sacola, sem deixar enviar pedido vazio
  const view: Step = cart.lines.length ? step : 'cart';
  const stepIndex = STEPS.findIndex(([id]) => id === view);
  const back = () => (view === 'cart' ? onClose() : go(view === 'dados' ? 'cart' : view === 'entrega' ? 'dados' : 'entrega'));
  const btn = 'w-full rounded-xl bg-brand py-3 font-medium text-brand-contrast disabled:opacity-50';

  /** Passo 1 → 2: avisa em português o que falta, no lugar do aviso do navegador */
  function toDelivery(e: FormEvent) {
    e.preventDefault();
    const phone = withAreaCode(form.phone, areaCode);
    const digits = localDigits(phone).length;
    const problems = {
      ...(digits < 10 ? { phone: digits ? `Faltam números no celular. Exemplo: (${areaCode || '87'}) 99999-0000` : 'Escreva o número do seu celular' } : {}),
      ...(form.name.trim().length < 2 ? { name: 'Escreva o seu nome' } : {}),
    };
    setForm((f) => ({ ...f, phone }));
    setFieldError(problems);
    if (problems.phone) return phoneInput.current?.focus();
    if (problems.name) return nameInput.current?.focus();
    go('entrega');
  }

  /** Passo 2 → 3: confere o que o formulário não consegue (bairro, horário) */
  function toPayment(e: FormEvent) {
    e.preventDefault();
    if (type === 'delivery' && !form.street.trim()) {
      setError('Escreva o nome da sua rua');
      return streetInput.current?.focus();
    }
    if (type === 'delivery' && !form.neighborhoodId) return setError('Escolha o seu bairro');
    if (when === 'later' && !slot.at) return setError('Escolha o dia e o horário do agendamento');
    // endereço digitado agora ou marcado pelo GPS não precisa de pergunta
    if (type === 'delivery' && remembered && !location && confirmed !== placeKey) {
      setAskAddress(true);
      setAwayM(null);
      metersFromAddress({ street: form.street, number: form.number, city: store.city, state: store.state }).then(setAwayM);
      return;
    }
    go('pagamento');
  }
  function confirmAddress() {
    setConfirmed(placeKey);
    setAskAddress(false);
    go('pagamento');
  }
  /** Está em outro lugar: limpa o endereço antigo inteiro, para não sobrar número ou referência de casa */
  function otherAddress() {
    setForm((f) => ({ ...f, zipCode: '', street: '', number: '', complement: '', reference: '', neighborhoodId: '' }));
    setAskAddress(false);
    setError('');
    requestAnimationFrame(() => streetInput.current?.focus());
  }

  if (askAddress) {
    const far = awayM !== null && awayM >= FAR_M;
    return (
      <Sheet onClose={() => setAskAddress(false)} label="Confirmar endereço">
        <div className="flex flex-col gap-4 px-5 pb-5 pt-6">
          <h2 className="pr-10 text-lg font-semibold">É para entregar neste endereço?</h2>
          <div className="flex gap-3 rounded-xl bg-zinc-50 px-4 py-3 ring-1 ring-zinc-200">
            <MapPin aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-zinc-500" />
            <div className="min-w-0 break-words">
              <strong className="block">
                {form.street}, {form.number.trim() || 's/n'}
              </strong>
              <span className="text-sm text-zinc-600">{[form.complement.trim(), hood?.name, form.reference.trim()].filter(Boolean).join(' · ')}</span>
            </div>
          </div>
          <div aria-live="polite">
            {far ? (
              <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
                Parece que você está a cerca de <strong>{Math.round(awayM / 1000)} km</strong> deste endereço. Confira antes de continuar.
              </p>
            ) : (
              <p className="text-sm text-zinc-600">É o endereço do seu último pedido. Se hoje você está em outro lugar, troque aqui.</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <button type="button" autoFocus onClick={confirmAddress} className={btn}>
              Sim, entregar aqui
            </button>
            <button type="button" onClick={otherAddress} className="w-full rounded-xl border border-zinc-300 bg-white py-3 font-medium text-zinc-900 hover:bg-zinc-50">
              Não, é em outro lugar
            </button>
          </div>
        </div>
      </Sheet>
    );
  }

  if (sentUrl) {
    return (
      <Sheet onClose={() => router.push(sentUrl)} label="Pedido enviado">
        <div className="flex flex-col items-center gap-3 px-5 py-12 text-center" role="status">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <Check aria-hidden className="h-7 w-7" />
          </span>
          <h2 className="text-lg font-semibold">Pedido enviado!</h2>
          <p className="text-sm text-zinc-600">Abrindo o acompanhamento…</p>
          <a href={sentUrl} className="text-sm font-medium text-brand underline">
            Acompanhar pedido
          </a>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet onClose={onClose} label="Sacola">
      {/* fixo no topo: voltar (ao cardápio na sacola, ao passo anterior depois) */}
      <header className="sticky top-0 z-[5] border-b border-zinc-100 bg-white px-5 pb-3 pt-3 pr-14">
        <button type="button" onClick={back} className="mb-1 flex items-center gap-1 text-sm font-medium text-zinc-600">
          <ChevronLeft aria-hidden className="h-4 w-4" />
          {view === 'cart' ? 'Voltar ao cardápio' : 'Voltar'}
        </button>
        <h2 className="text-lg font-semibold">{view === 'cart' ? 'Sua sacola' : STEPS[stepIndex][1]}</h2>
        {view === 'cart' ? (
          <p className="text-sm text-zinc-500">{store.name}</p>
        ) : (
          <div className="mt-2 flex items-center gap-2" aria-label={`Passo ${stepIndex + 1} de ${STEPS.length}`}>
            {STEPS.map(([id], i) => (
              <span key={id} className={`h-1.5 flex-1 rounded-full ${i <= stepIndex ? 'bg-brand' : 'bg-zinc-200'}`} />
            ))}
            <span className="shrink-0 text-xs text-zinc-500">
              {stepIndex + 1} de {STEPS.length}
            </span>
          </div>
        )}
      </header>

      {view === 'cart' && (
        <>
          <ul className="divide-y divide-zinc-100">
            {cart.lines.map((l) => (
              <li key={l.key} className="px-5 py-4">
                <div className="min-w-0">
                  <div className="font-medium">{l.name}</div>
                  {l.flavorNames?.map((n) => (
                    <div key={n} className="text-sm text-zinc-600">
                      {n}
                    </div>
                  ))}
                  {optionSummary(l.options).map((o) => (
                    <div key={o.group} className="text-sm text-zinc-500">
                      {o.group}: <span className="text-zinc-700">{o.names}</span>
                    </div>
                  ))}
                  {l.notes && <div className="text-sm italic text-zinc-500">“{l.notes}”</div>}
                </div>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <span className="font-semibold">{formatBRL(lineTotal(l))}</span>
                  <Stepper
                    value={l.quantity}
                    onChange={(v) => cart.setQuantity(l.key, v)}
                    label={`${l.soldByWeight ? 'Peso' : 'Quantidade'} de ${l.name}`}
                    disableAdd={l.quantity >= (l.soldByWeight ? MAX_WEIGHT_UNITS : 99)}
                    display={l.soldByWeight ? weightLabel : undefined}
                    removes
                  />
                </div>
              </li>
            ))}
          </ul>
          {cart.lines.length === 0 && <p className="px-5 py-10 text-center text-zinc-500">Sua sacola está vazia.</p>}
          {cart.lines.length > 0 && <Upsell products={suggestions} menu={menu} onAdd={cart.add} onOpen={onOpenProduct} />}
          <footer className="sticky bottom-0 border-t border-zinc-200 bg-white p-4">
            <div className="mb-3 flex justify-between text-sm">
              <span className="text-zinc-500">Subtotal</span>
              <span className="font-medium">{formatBRL(cart.subtotalCents)}</span>
            </div>
            <button onClick={() => go('dados')} disabled={!cart.lines.length || (!store.isOpenNow && !canSchedule)} className={btn}>
              {store.isOpenNow ? 'Continuar' : canSchedule ? 'Continuar e agendar' : 'Loja fechada no momento'}
            </button>
          </footer>
        </>
      )}

      {/* 1. seus dados: o celular primeiro, que traz o resto */}
      {view === 'dados' && (
        <form
          noValidate
          onSubmit={toDelivery}
          className="flex flex-col"
        >
          <div className="flex flex-col gap-4 px-5 py-4">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">Seu celular (WhatsApp)</span>
              <input
                ref={phoneInput}
                required
                aria-invalid={!!fieldError.phone}
                placeholder={`(${areaCode || '00'}) 00000-0000`}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                autoFocus={!form.phone}
                value={form.phone}
                onChange={(e) => {
                  const phone = maskPhone(e.target.value);
                  setForm((f) => ({ ...f, phone }));
                  setFieldError((x) => ({ ...x, phone: undefined }));
                }}
                onBlur={() => setForm((f) => ({ ...f, phone: withAreaCode(f.phone, areaCode) }))}
                className={`${inputCls} text-base ${fieldError.phone ? 'border-red-600' : ''}`}
              />
              {fieldError.phone && <span role="alert" className="text-sm font-medium text-red-700">{fieldError.phone}</span>}
              <span className="text-xs text-zinc-500">Com ele a loja fala com você sobre o pedido.{areaCode && ` Sem o DDD, usamos o ${areaCode}.`}</span>
            </label>
            {found?.name && (
              <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
                Que bom te ver de novo, <strong>{found.name.split(' ')[0]}</strong>! Completamos seus dados.
              </p>
            )}
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">Seu nome</span>
              <input
                ref={nameInput}
                required
                aria-invalid={!!fieldError.name}
                placeholder="Como devemos te chamar"
                autoComplete="name"
                value={form.name}
                onChange={(e) => {
                  set('name')(e);
                  setFieldError((x) => ({ ...x, name: undefined }));
                }}
                className={`${inputCls} text-base ${fieldError.name ? 'border-red-600' : ''}`}
              />
              {fieldError.name && <span role="alert" className="text-sm font-medium text-red-700">{fieldError.name}</span>}
            </label>
            {loyaltyStatus && (
              <Section title="Cartão fidelidade">
                <LoyaltyCheckout status={loyaltyStatus} using={false} subtotalCents={cart.subtotalCents} preview />
              </Section>
            )}
            {rules && balance !== null && (
              <Section title="Seus pontos">
                <PointsCheckout rules={rules} balance={balance} selected="" value={valueOf} onPick={pickReward} willEarn={willEarn} preview />
              </Section>
            )}
          </div>
          <footer className="sticky bottom-0 border-t border-zinc-200 bg-white p-4">
            <button className={btn}>Continuar</button>
          </footer>
        </form>
      )}

      {/* 2. como e onde receber */}
      {view === 'entrega' && (
        <form noValidate onSubmit={toPayment} className="flex flex-col">
          <div className="flex flex-col gap-5 px-5 py-4">
            {modes.length > 1 && (
              <Section title="Como você quer receber?">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {modes.map(([id, label]) => (
                    <Choice
                      key={id}
                      checked={type === id}
                      onSelect={() => {
                        setType(id);
                        // os horários mudam com a modalidade (entrega leva mais tempo)
                        setSlot({ at: '', label: '' });
                      }}
                      name="type"
                    >
                      {label}
                    </Choice>
                  ))}
                </div>
              </Section>
            )}

            {canSchedule && (
              <Section title={type === 'delivery' ? 'Quando você quer receber?' : 'Quando você vem buscar?'}>
                <div className="mb-3 grid grid-cols-2 gap-2">
                  <Choice checked={when === 'now'} onSelect={() => store.isOpenNow && setWhen('now')} name="when" disabled={!store.isOpenNow}>
                    {store.isOpenNow ? 'O quanto antes' : 'Agora (fechada)'}
                  </Choice>
                  <Choice checked={when === 'later'} onSelect={() => setWhen('later')} name="when">
                    Agendar
                  </Choice>
                </div>
                {when === 'later' && (
                  <SchedulePicker tenantKey={tenantKey} storeSlug={store.slug} type={type} value={slot.at} onChange={(at, label) => setSlot({ at, label })} />
                )}
              </Section>
            )}

            {type === 'delivery' && (
              <Section title="Endereço de entrega">
                <div className="mb-3">
                  <MyLocationButton value={location} onChange={setLocation} onAddress={fillFromLocation} />
                </div>
                <div className="grid grid-cols-6 gap-3">
                  <Labeled label="Rua" className="col-span-6">
                    <input ref={streetInput} required placeholder="Nome da rua" autoComplete="address-line1" value={form.street} onChange={set('street')} className={inputCls} />
                  </Labeled>
                  <Labeled label="Número" className="col-span-2">
                    <input placeholder="Ex.: 120" value={form.number} onChange={set('number')} className={inputCls} />
                  </Labeled>
                  <Labeled label="Complemento" optional className="col-span-4">
                    <input placeholder="Casa, apartamento" value={form.complement} onChange={set('complement')} className={inputCls} />
                  </Labeled>
                  <p className="col-span-6 -mt-1 text-xs text-zinc-500">Sem número? Deixe em branco e escreva um ponto de referência.</p>
                  <Labeled label="Bairro" className="col-span-6">
                    <select required value={form.neighborhoodId} onChange={set('neighborhoodId')} className={inputCls}>
                      <option value="">Escolha o bairro</option>
                      {neighborhoods.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.name} – {n.feeCents ? formatBRL(n.feeCents) : 'entrega grátis'}
                        </option>
                      ))}
                    </select>
                  </Labeled>
                  <Labeled label="Ponto de referência" optional className="col-span-6">
                    <input placeholder="Ex.: perto da farmácia" value={form.reference} onChange={set('reference')} className={inputCls} />
                  </Labeled>
                  <Labeled label="CEP" optional className="col-span-3">
                    <input placeholder="Se souber" value={form.zipCode} onChange={set('zipCode')} onBlur={lookupCep} inputMode="numeric" className={inputCls} />
                  </Labeled>
                  {!form.zipCode.trim() && (
                    <StreetSearch street={form.street} city={store.city} state={store.state} onPick={pickStreet} />
                  )}
                </div>
                {neighborhoods.length === 0 && <p className="mt-2 text-sm text-red-600">Esta loja ainda não cadastrou bairros de entrega.</p>}
                <p className="mt-2 text-xs text-zinc-500">Não achou seu bairro? A loja ainda não entrega aí; você pode retirar no balcão.</p>
              </Section>
            )}

            {type === 'pickup' && (
              <p className="rounded-xl bg-zinc-50 px-4 py-3 text-sm text-zinc-700">
                Retire em <strong>{store.street}, {store.number}</strong> · {store.neighborhood}.{when === 'now' && ` Fica pronto em ${store.pickupTimeMin}–${store.pickupTimeMax} min.`}
              </p>
            )}

            {type === 'dine_in' && (
              <Section title="Mesa ou comanda (opcional)">
                <input placeholder="Número da mesa ou comanda, se souber" value={form.tableLabel} onChange={set('tableLabel')} className={inputCls} />
                <p className="mt-1 text-xs text-zinc-500">Não sabe o número? Tudo bem: chamamos você pelo nome.</p>
              </Section>
            )}
          </div>
          <footer className="sticky bottom-0 border-t border-zinc-200 bg-white p-4">
            {type === 'delivery' && hood && (
              <div className="mb-3 flex justify-between text-sm">
                <span className="text-zinc-500">Taxa de entrega</span>
                <span className="font-medium">{fee ? formatBRL(fee) : 'Grátis'}</span>
              </div>
            )}
            {error && <p className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button className={btn}>Continuar</button>
          </footer>
        </form>
      )}

      {/* 3. pagamento: fidelidade, cupom, forma de pagamento e o resumo */}
      {view === 'pagamento' && (
        <form onSubmit={submit} className="flex flex-col">
          <div className="flex flex-col gap-5 px-5 py-4">
            {loyaltyStatus && (
              <Section title="Cartão fidelidade">
                <LoyaltyCheckout
                  status={loyaltyStatus}
                  using={rewardOn}
                  subtotalCents={cart.subtotalCents}
                  onUse={(v) => {
                    setUseReward(v);
                    // prêmio e cupom não se somam: usar o prêmio tira o cupom
                    if (v) {
                      setCoupon(null);
                      setCouponError('');
                    }
                  }}
                />
              </Section>
            )}

            {rules && balance !== null && (
              <Section title="Seus pontos">
                <PointsCheckout rules={rules} balance={balance} selected={picked?.id ?? ''} value={valueOf} onPick={pickReward} willEarn={willEarn} />
              </Section>
            )}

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
                  if (c) {
                    setUseReward(false);
                    setPointsReward('');
                  }
                }}
                error={couponError}
                onError={setCouponError}
              />
            </Section>

            <Section title={type === 'delivery' ? 'Pagamento na entrega' : 'Pagamento na loja'}>
              <div className="grid grid-cols-2 gap-2">
                {payments.map((id) => (
                  <Choice key={id} checked={payment === id} onSelect={() => { setPayment(id); setError(''); }} name="payment">
                    {PAYMENT_LABELS[id]}
                  </Choice>
                ))}
              </div>
              {payment === 'voucher' && brands.length > 0 && (
                <fieldset className="mt-3">
                  <legend className="mb-2 text-sm font-medium">Qual é o seu vale?</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {brands.map((b) => (
                      <Choice key={b} checked={brand === b} onSelect={() => setBrand(b)} name="voucher-brand">
                        {b}
                      </Choice>
                    ))}
                  </div>
                </fieldset>
              )}
              {payment === 'cash' && (
                <label className="mt-3 flex flex-col gap-1.5 text-sm">
                  <span className="font-medium">Troco para quanto?</span>
                  <input inputMode="decimal" placeholder="Ex.: 100" value={changeFor} onChange={(e) => {
                      setError('');
                      setChangeFor(e.target.value);
                    }} className={`${inputCls} max-w-40`} />
                  <span className="text-xs text-zinc-500">Não precisa de troco? Deixe em branco.</span>
                </label>
              )}
            </Section>

            <Section title="Observações do pedido">
              <textarea value={form.notes} onChange={set('notes')} maxLength={300} placeholder="Ex.: interfone com defeito, ligar ao chegar" className={`${inputCls} min-h-16`} />
            </Section>

            {/* confere antes de enviar: quem, como e quando */}
            <p className="rounded-xl bg-zinc-50 px-4 py-3 text-sm text-zinc-700">
              <strong>{form.name.trim()}</strong> · {form.phone}
              <br />
              {type === 'delivery' ? `Entrega em ${form.street}, ${form.number.trim() || 's/n'}${hood ? ` · ${hood.name}` : ''}` : type === 'pickup' ? 'Retirada na loja' : `Comer no local${form.tableLabel.trim() ? ` · mesa ${form.tableLabel.trim()}` : ''}`}
              {when === 'later' && slot.label && ` · agendado para ${slot.label}`}
            </p>
          </div>

          <footer className="sticky bottom-0 border-t border-zinc-200 bg-white p-4">
            <dl className="mb-3 flex flex-col gap-1 text-sm">
              <Row label="Subtotal" value={formatBRL(cart.subtotalCents)} />
              {type === 'delivery' && <Row label="Taxa de entrega" value={fee ? formatBRL(fee) : 'Grátis'} />}
              {discount > 0 && (
                <Row label={picked ? `Pontos (${picked.label})` : rewardOn ? 'Cartão fidelidade' : `Desconto (${coupon?.code})`} value={<span className="text-emerald-700">− {formatBRL(discount)}</span>} />
              )}
              <Row label={<strong>Total</strong>} value={<strong>{formatBRL(total)}</strong>} />
            </dl>
            {belowMin && <p className="mb-2 text-sm text-amber-700">Pedido mínimo: {formatBRL(minOrder)}</p>}
            {error && <p className="mb-2 whitespace-pre-line rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button disabled={sending || belowMin} className={btn}>
              {sending ? 'Enviando pedido…' : `Fazer pedido · ${formatBRL(total)}`}
            </button>
          </footer>
        </form>
      )}
    </Sheet>
  );
}

/** Nome do campo sempre à vista: o texto de dentro some quando a pessoa começa a escrever. */
function Labeled({ label, optional, className = '', children }: { label: string; optional?: boolean; className?: string; children: ReactNode }) {
  return (
    <label className={`flex flex-col justify-end gap-1 text-sm ${className}`}>
      <span className="font-medium">
        {label}
        {optional && <span className="font-normal text-zinc-500"> (opcional)</span>}
      </span>
      {children}
    </label>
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

function Choice({
  checked,
  onSelect,
  name,
  disabled,
  children,
}: {
  checked: boolean;
  onSelect: () => void;
  name: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <label
      className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm ${checked ? 'border-brand bg-brand/5 font-medium' : 'border-zinc-200'} ${disabled ? 'cursor-not-allowed text-zinc-400' : 'cursor-pointer'}`}
    >
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} className="h-4 w-4 accent-[var(--brand-primary)]" />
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
