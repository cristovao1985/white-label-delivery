'use client';

import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Check } from '@/components/icons';
import { describeGroupRule, formatBRL } from '@/lib/api';
import type { CartLine, CartLineOption } from '@/lib/cart';
import { sizedLabels } from '@/lib/sized';
import { fold } from '@/lib/text';
import { Stepper } from './product-sheet';
import { KioskSheet, kioskList, kioskTile } from '@/components/kiosk/kiosk-sheet';
import { TouchField } from '@/components/kiosk/touch-keyboard';
import { Sheet } from './sheet';
import { saleDaysLabel } from '@/lib/sale-days';

export interface PizzaCategoryData {
  id: string;
  name: string;
  itemLabel?: string | null;
  choiceLabel?: string;
  sizes: { id: string; name: string; slices: number | null; maxFlavors: number }[];
  products: {
    id: string;
    name: string;
    description: string | null;
    imageUrl?: string | null;
    isAvailable: boolean;
    saleDays?: number[] | null;
    offToday?: boolean;
    sizePrices?: Record<string, number>;
    /** tamanhos em promoção: { sizeId: preço normal } */
    sizeRegularPrices?: Record<string, number>;
  }[];
  categoryGroupIds?: string[];
}

export interface PizzaGroupData {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: { id: string; name: string; priceCents: number; maxQuantity: number; isAvailable: boolean; sizePrices?: Record<string, number> }[];
}

const FRACTION = ['', '', '½', '⅓', '¼'];

/** Preço da pizza: sabor mais caro ou média dos sabores, no tamanho escolhido. */
export function pizzaBasePrice(prices: number[], pricing: 'highest' | 'average') {
  if (!prices.length) return 0;
  return pricing === 'average' ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : Math.max(...prices);
}

/** sabores à vista antes do "Ver mais" */
const FEW = 7;

export function PizzaSheet({
  category,
  groups,
  pricing,
  initialSizeId,
  initialFlavorId,
  canOrder,
  allowUnavailable,
  kiosk,
  onClose,
  onAdd,
}: {
  category: PizzaCategoryData;
  groups: PizzaGroupData[];
  pricing: 'highest' | 'average';
  initialSizeId?: string;
  initialFlavorId?: string;
  canOrder: boolean;
  /** painel do gestor: pode vender sabor esgotado */
  allowUnavailable?: boolean;
  /** totem: escolhas em área própria, separadas da foto */
  kiosk?: boolean;
  onClose: () => void;
  onAdd: (line: Omit<CartLine, 'key'>) => void;
}) {
  const sizes = category.sizes;
  const L = sizedLabels(category);
  /** item que só tem tamanho (batata frita P, M e G): já veio escolhido, então não pergunta o "sabor" */
  const fixed = L.mixes ? undefined : category.products.find((p) => p.id === (initialFlavorId ?? (category.products.length === 1 ? category.products[0].id : '')));
  const one = L.one.toLowerCase();
  /** cliente (site e totem): escolhe o tamanho de propósito; no painel, o atendente segue com tudo aberto */
  const guided = !allowUnavailable;
  /** o cliente já tocou num sabor: a tela é daquele sabor, e os outros vêm embaixo, para quem quer dividir */
  const fromFlavor = guided && !fixed && !!initialFlavorId;
  const [showAll, setShowAll] = useState(false);
  const firstSizeFor = (flavorId?: string) =>
    sizes.find((s) => (flavorId ? category.products.find((p) => p.id === flavorId)?.sizePrices?.[s.id] !== undefined : true))?.id ?? sizes[0]?.id;
  const [sizeId, setSizeId] = useState(() => {
    if (guided && !initialSizeId) {
      const sold = category.products.find((p) => p.id === (initialFlavorId ?? fixed?.id));
      if (sizes.filter((s) => !sold || sold.sizePrices?.[s.id] !== undefined).length > 1) return '';
    }
    return (initialSizeId && (!fixed || fixed.sizePrices?.[initialSizeId] !== undefined) ? initialSizeId : undefined) ?? firstSizeFor(initialFlavorId ?? fixed?.id) ?? '';
  });
  const [flavorIds, setFlavorIds] = useState<string[]>(() => (initialFlavorId ? [initialFlavorId] : fixed ? [fixed.id] : []));
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [showErrors, setShowErrors] = useState(false);

  const size = sizes.find((s) => s.id === sizeId);
  // sem tamanho ainda: pode marcar até o que o maior tamanho aceita
  const max = size?.maxFlavors ?? (fromFlavor ? Math.max(1, ...sizes.map((s) => s.maxFlavors)) : 1);
  const catGroups = useMemo(
    () => (category.categoryGroupIds ?? []).map((id) => groups.find((g) => g.id === id)).filter((g): g is PizzaGroupData => !!g),
    [category.categoryGroupIds, groups],
  );

  // ao trocar de tamanho, mantém só os sabores vendidos nele e dentro do limite
  function chooseSize(id: string) {
    const s = sizes.find((x) => x.id === id);
    setSizeId(id);
    setFlavorIds((ids) => ids.filter((f) => category.products.find((p) => p.id === f)?.sizePrices?.[id] !== undefined).slice(0, s?.maxFlavors ?? 1));
  }

  function toggleFlavor(id: string) {
    setFlavorIds((ids) => {
      if (ids.includes(id)) return ids.filter((x) => x !== id);
      if (max === 1) return [id]; // um sabor só: troca
      if (ids.length >= max) return ids;
      return [...ids, id];
    });
  }

  const optionPrice = (o: PizzaGroupData['options'][number]) => o.sizePrices?.[sizeId] ?? o.priceCents;
  const groupTotal = (g: PizzaGroupData) => g.options.reduce((n, o) => n + (picks[o.id] ?? 0), 0);
  function setPick(g: PizzaGroupData, optionId: string, qty: number) {
    setPicks((p) => {
      const next = { ...p };
      if (g.maxSelect === 1) g.options.forEach((o) => delete next[o.id]);
      if (qty > 0) next[optionId] = Math.min(qty, g.maxSelect);
      else delete next[optionId];
      return next;
    });
  }

  const flavors = flavorIds.map((id) => category.products.find((p) => p.id === id)!).filter(Boolean);
  const base = pizzaBasePrice(
    flavors.map((f) => f.sizePrices?.[sizeId] ?? 0),
    pricing,
  );
  const extras: CartLineOption[] = catGroups.flatMap((g) =>
    g.options.filter((o) => picks[o.id]).map((o) => ({ optionId: o.id, groupName: g.name, name: o.name, priceCents: optionPrice(o), quantity: picks[o.id] })),
  );
  const unit = base + extras.reduce((n, o) => n + o.priceCents * o.quantity, 0);
  const missingGroups = catGroups.filter((g) => groupTotal(g) < g.minSelect);

  const term = search.trim().toLowerCase();
  const list = category.products.filter((p) => !term || p.name.toLowerCase().includes(term));
  /** quanto fica em cada tamanho com o que já foi escolhido (sem sabor ainda: o mais barato) */
  const priceIn = (id: string) => {
    if (flavors.length) return pizzaBasePrice(flavors.map((f) => f.sizePrices?.[id] ?? 0), pricing);
    const all = category.products.map((p) => p.sizePrices?.[id]).filter((x): x is number => x !== undefined);
    return all.length ? Math.min(...all) : undefined;
  };
  /** tamanhos em que o sabor tocado é vendido */
  const start = fixed ?? (fromFlavor ? category.products.find((p) => p.id === initialFlavorId) : undefined);
  const shownSizes = sizes.filter((s) => !start || start.sizePrices?.[s.id] !== undefined);
  /** por que este tamanho não serve para os sabores já marcados (vazio: serve) */
  const blocked = (s: (typeof sizes)[number]) =>
    !fromFlavor ? '' : flavors.length > Math.max(1, s.maxFlavors) ? `só ${L.count(s.maxFlavors).replace(/^até /, '')}` : flavors.some((f) => f.sizePrices?.[s.id] === undefined) ? `não tem ${flavors.length > 1 ? 'um dos sabores' : `este ${one}`}` : '';
  // "Pizza Calabresa"; sem repetir quando o sabor já traz o nome do item ("Pizza de frango") nem usar o nome da categoria
  const prefix = L.item === category.name || flavors.some((f) => fold(f.name).startsWith(fold(L.item))) ? '' : `${L.item} `;
  /** o sabor tocado vem no topo; dos outros, os primeiros já aparecem e o resto abre no botão, para a borda não ficar longe */
  const pinned = fromFlavor ? [...list].sort((a, b) => Number(b.id === initialFlavorId) - Number(a.id === initialFlavorId)) : list;
  const few = fromFlavor && !showAll && !term && pinned.length > FEW + 2;
  const shownFlavors = few ? pinned.slice(0, FEW) : pinned;
  const title = fromFlavor && flavors.length ? `${prefix}${flavors.length > 1 ? flavors.map((f) => `${FRACTION[flavors.length]} ${f.name}`).join(' + ') : flavors[0].name}` : L.build;

  function add() {
    // falta escolha: o botão leva até ela (o texto do botão já diz qual é)
    if (!size) {
      setShowErrors(true);
      document.getElementById('pz-size')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (!flavors.length || missingGroups.length) {
      setShowErrors(true);
      document.getElementById(!flavors.length ? 'pz-flavors' : `pz-grp-${missingGroups[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    onAdd({
      productId: '',
      pizza: { categoryId: category.id, sizeId, flavorIds },
      flavorNames: flavors.map((f) => (flavors.length > 1 ? `${FRACTION[flavors.length]} ${f.name}` : f.name)),
      name: `${L.item} ${size?.name ?? ''}`, // igual ao que a API grava: "Pizza Grande", "Açaí 500 ml"
      imageUrl: null,
      unitPriceCents: unit,
      quantity,
      notes,
      options: extras,
    });
  }

  // foto dos sabores escolhidos (meio a meio: lado a lado)
  const photo = flavors.some((f) => f.imageUrl) && (
        <div className={`grid w-full shrink-0 grid-rows-[minmax(0,1fr)] gap-0.5 bg-zinc-100 ${kiosk ? 'h-full' : 'aspect-video max-h-48 min-h-0 sm:max-h-none'} ${flavors.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {flavors.slice(0, 2).map((f) =>
            f.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={f.id} src={f.imageUrl} alt={f.name} className="h-full w-full object-cover" />
            ) : (
              <div key={f.id} className="flex items-center justify-center text-sm text-zinc-400">
                {f.name}
              </div>
            ),
          )}
        </div>
  );
  const info = (
      <div className="flex flex-col gap-1 p-5 pb-3">
        <h2 className="text-xl font-semibold">{fixed?.name ?? title}</h2>
        {fixed?.description && <p className="text-sm text-zinc-600">{fixed.description}</p>}
        {fromFlavor && flavors.length === 1 && flavors[0].description && <p className="text-sm text-zinc-600">{flavors[0].description}</p>}
        <p className="text-sm text-zinc-500">
          {!fromFlavor && category.name !== fixed?.name && category.name}
          {!fromFlavor && max > 1 && ` · ${L.count(max)} no tamanho ${size?.name}`}
        </p>
      </div>
  );
  const options = (
    <>

      {/* tamanho */}
      <section id="pz-size" className={`scroll-mt-2 border-t border-zinc-100 px-5 py-3 ${showErrors && !size ? 'bg-red-50' : ''}`}>
        <h3 className={`mb-2 ${guided ? 'text-base font-semibold' : 'font-medium'}`}>{guided ? (fixed ? 'Qual você quer?' : 'Qual tamanho você quer?') : fixed ? 'Tamanho' : '1. Tamanho'}</h3>
        {guided ? (
          <div className="flex flex-col gap-2">
            {shownSizes.map((s) => {
              const price = priceIn(s.id);
              const on = s.id === sizeId;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  disabled={!!blocked(s)}
                  onClick={() => chooseSize(s.id)}
                  className={`flex min-h-14 items-center gap-3 rounded-xl border bg-white px-3 py-2 text-left disabled:opacity-50 ${on ? 'border-brand ring-1 ring-brand' : 'border-zinc-300 hover:border-zinc-500'}`}
                >
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${on ? 'border-brand bg-brand text-brand-contrast' : 'border-zinc-400'}`}>
                    {on && <Check aria-hidden strokeWidth={3} className="h-4 w-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-medium">{s.name}</span>
                    <span className="block text-sm text-zinc-600">
                      {[s.slices ? `${s.slices} fatias` : '', blocked(s) || (L.mixes ? L.count(s.maxFlavors) : '')].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {price !== undefined && (
                    <span className="shrink-0 text-right">
                      {!flavors.length && <span className="block text-xs text-zinc-600">a partir de</span>}
                      {flavors.length === 1 && flavors[0].sizeRegularPrices?.[s.id] !== undefined && (
                        <span className="block text-xs text-zinc-500 line-through">{formatBRL(flavors[0].sizeRegularPrices[s.id])}</span>
                      )}
                      <span className="text-base font-semibold">{formatBRL(price)}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {shownSizes.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => chooseSize(s.id)}
              className={`rounded-xl border px-3 py-2 text-left text-sm ${s.id === sizeId ? 'border-brand bg-brand/10 font-medium' : 'border-zinc-200 hover:bg-zinc-50'}`}
            >
              {s.name}
              <span className="block text-xs font-normal text-zinc-500">
                {s.slices ? `${s.slices} fatias` : ''}
                {s.slices && L.mixes ? ' · ' : ''}
                {L.mixes ? L.count(s.maxFlavors) : ''}
                {fixed && formatBRL(fixed.sizePrices![s.id])}
              </span>
            </button>
          ))}
        </div>
        )}
      </section>

      {/* sabores */}
      <section id="pz-flavors" className={`scroll-mt-2 border-t border-zinc-100 ${fixed || (guided && !fromFlavor && !size) ? 'hidden' : ''}`}>
        <header className={`flex items-center justify-between gap-3 px-5 py-3 ${showErrors && !flavors.length ? 'bg-red-50' : 'bg-zinc-50'}`}>
          <div>
            <h3 className="font-medium">{guided ? '' : '2. '}{fromFlavor && max > 1 && flavors.length < 2 ? `Quer dividir? Escolha ${one === 'opção' ? 'outra' : 'outro'} ${one}` : max > 1 ? `${L.many} (${flavorIds.length}/${max})` : L.one}</h3>
            <p className="text-xs text-zinc-500">{fromFlavor && max > 1 ? `Opcional, até ${max} ${L.many.toLowerCase()}` : max > 1 ? `Escolha de 1 a ${max}` : 'Escolha 1'}</p>
            {max > 1 && <p className="text-xs text-zinc-500">{pricing === 'average' ? `Com mais de um, o preço é a média` : 'Com mais de um, vale o preço do mais caro'}</p>}
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Buscar ${one}`}
            className="w-36 rounded-full border border-zinc-300 bg-white px-3 py-1 text-sm outline-none focus:border-brand"
          />
        </header>
        <ul className={kiosk ? kioskList : 'divide-y divide-zinc-100'}>
          {shownFlavors.map((p) => {
            const price = p.sizePrices?.[sizeId];
            const selected = flavorIds.includes(p.id);
            const notInSize = !!size && price === undefined;
            const soldOut = !p.isAvailable && !allowUnavailable;
            const full = !selected && max > 1 && flavorIds.length >= max;
            const disabled = notInSize || soldOut || full;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleFlavor(p.id)}
                  className={`flex w-full items-center gap-3 py-2.5 text-left ${kiosk ? `h-full px-3 ${kioskTile(selected)}` : 'px-5'} ${disabled ? 'opacity-45' : 'hover:bg-zinc-50'}`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${max === 1 ? 'rounded-full' : ''} border ${selected ? 'border-brand bg-brand text-brand-contrast' : 'border-zinc-300'}`}
                  >
                    {selected && <Check aria-hidden strokeWidth={3} className="h-3.5 w-3.5" />}
                  </span>
                  {p.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.imageUrl} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{p.name}</span>
                    {p.description && <span className="block truncate text-xs text-zinc-500">{p.description}</span>}
                    {notInSize && <span className="text-xs text-zinc-500">não disponível neste tamanho</span>}
                    {p.offToday ? (
                      <span className="text-xs text-amber-700">{saleDaysLabel(p.saleDays)}</span>
                    ) : (
                      !p.isAvailable && <span className="text-xs text-red-600">{allowUnavailable ? 'marcado como esgotado' : 'esgotado'}</span>
                    )}
                  </span>
                  {price !== undefined && (
                    <span className="shrink-0 text-right text-sm text-zinc-700">
                      {p.sizeRegularPrices?.[sizeId] !== undefined && (
                        <span className="block text-xs text-zinc-400 line-through">{formatBRL(p.sizeRegularPrices[sizeId])}</span>
                      )}
                      <span className={p.sizeRegularPrices?.[sizeId] !== undefined ? 'font-semibold text-emerald-700' : ''}>{formatBRL(price)}</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {few && (
          <div className="px-5 py-3">
            <button type="button" onClick={() => setShowAll(true)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-zinc-300 px-3 py-2 text-sm font-medium hover:border-zinc-500">
              Ver mais {pinned.length - FEW} {L.many.toLowerCase()}
              <ChevronDown aria-hidden className="h-5 w-5 text-zinc-500" />
            </button>
          </div>
        )}
      </section>

      {/* bordas e adicionais da categoria */}
      {(!guided || size) && catGroups.map((g, gi) => {
        const total = groupTotal(g);
        const invalid = showErrors && total < g.minSelect;
        return (
          <section key={g.id} id={`pz-grp-${g.id}`} className="scroll-mt-2 border-t border-zinc-100">
            <header className={`flex items-center justify-between gap-3 px-5 py-3 ${invalid ? 'bg-red-50' : 'bg-zinc-50'}`}>
              <div>
                <h3 className="font-medium">
                  {fixed || guided ? '' : `${gi + 3}. `}
                  {g.name}
                </h3>
                <p className="text-xs text-zinc-500">
                  {describeGroupRule(g)}
                  {g.maxSelect > 1 && ` · ${total}/${g.maxSelect}`}
                </p>
              </div>
              {g.minSelect > 0 && (
                <span className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${total >= g.minSelect ? 'bg-emerald-100 text-emerald-800' : 'bg-zinc-800 text-white'}`}>
                  {total >= g.minSelect ? 'OK' : 'Obrigatório'}
                </span>
              )}
            </header>
            <ul className={kiosk ? kioskList : 'divide-y divide-zinc-100'}>
              {g.options.map((o) => {
                const qty = picks[o.id] ?? 0;
                const disabled = !o.isAvailable && !allowUnavailable;
                const price = optionPrice(o);
                return (
                  <li key={o.id} className={disabled ? 'opacity-45' : ''}>
                    <label className={`flex h-full items-center gap-3 py-2.5 ${kiosk ? `px-3 ${kioskTile(qty > 0)}` : 'px-5'} ${disabled ? '' : 'cursor-pointer'}`}>
                    <span className="min-w-0 flex-1 text-sm">
                      {o.name}
                      {price > 0 && <span className="block text-xs text-zinc-600">+ {formatBRL(price)}</span>}
                    </span>
                    {g.maxSelect === 1 ? (
                      <input
                        type="radio"
                        name={g.id}
                        aria-label={o.name}
                        disabled={disabled}
                        checked={qty > 0}
                        onChange={() => setPick(g, o.id, 1)}
                        onClick={() => qty > 0 && g.minSelect === 0 && setPick(g, o.id, 0)}
                        className="h-5 w-5 accent-[var(--brand-primary)]"
                      />
                    ) : (
                      <input
                        type="checkbox"
                        aria-label={o.name}
                        disabled={disabled || (!qty && total >= g.maxSelect)}
                        checked={qty > 0}
                        onChange={(e) => setPick(g, o.id, e.target.checked ? 1 : 0)}
                        className="h-5 w-5 accent-[var(--brand-primary)]"
                      />
                    )}
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      <div className="border-t border-zinc-100 p-5">
        {kiosk ? (
          <div className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Alguma observação?</span>
            <TouchField kind="notes" label="Alguma observação?" value={notes} onChange={setNotes} max={200} placeholder={L.item === 'Pizza' ? 'Ex.: bem passada, sem azeitona na metade calabresa' : 'Ex.: sem açúcar, caprichar na cobertura'} className="min-h-16 rounded-lg border border-zinc-300 px-3 py-2" />
          </div>
        ) : (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Alguma observação?</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value.slice(0, 200))}
              placeholder={L.item === 'Pizza' ? 'Ex.: bem passada, sem azeitona na metade calabresa' : 'Ex.: sem açúcar, caprichar na cobertura'}
              className="min-h-16 rounded-lg border border-zinc-300 px-3 py-2 outline-none focus:border-brand"
            />
          </label>
        )}
      </div>

    </>
  );
  const actions = (
    <>
        {showErrors && !size && <p role="alert" className="text-sm font-medium text-red-700">{fixed ? 'Toque na opção que você quer.' : 'Toque no tamanho que você quer.'}</p>}
        {showErrors && size && !flavors.length && <p className="text-sm text-red-600">Escolha pelo menos um(a) {one}.</p>}
        {showErrors && size && missingGroups.length > 0 && <p className="text-sm text-red-600">Escolha uma opção em {missingGroups.map((g) => g.name).join(', ')}.</p>}
        <div className="flex items-center gap-3">
          <Stepper value={quantity} min={1} onChange={setQuantity} label="Quantidade" />
          <button
            onClick={add}
            disabled={!canOrder}
            className="flex min-w-0 flex-1 items-center justify-between rounded-xl bg-brand px-4 py-3 font-medium text-brand-contrast disabled:opacity-50"
          >
            <span className="min-w-0 truncate text-left">
              {!canOrder ? 'Loja fechada' : !size ? (fixed ? 'Escolha uma opção' : 'Escolha o tamanho') : !flavors.length && guided ? `Escolha ${one === 'opção' ? 'a' : 'o'} ${one}` : !flavors.length ? `Escolha: ${max > 1 ? L.many : L.one}` : missingGroups.length ? 'Continuar' : 'Adicionar'}
            </span>
            {size && (!guided || flavors.length > 0) && <span className="shrink-0 pl-3">{formatBRL(unit * quantity)}</span>}
          </button>
        </div>
    </>
  );

  const label = `${fixed?.name ?? title} · ${category.name}`;
  if (kiosk)
    return (
      <KioskSheet label={label} photo={photo} info={info} footer={<div className="flex min-w-0 flex-1 flex-col gap-2">{actions}</div>} hasOptions onClose={onClose}>
        {options}
      </KioskSheet>
    );
  return (
    <Sheet onClose={onClose} label={label}>
      {photo}
      {info}
      {options}
      <footer className="sticky bottom-0 flex flex-col gap-2 border-t border-zinc-200 bg-white p-4">{actions}</footer>
    </Sheet>
  );
}
