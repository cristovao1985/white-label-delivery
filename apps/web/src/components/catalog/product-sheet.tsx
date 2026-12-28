'use client';

import { useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { describeGroupRule, formatBRL } from '@/lib/api';
import type { CartLine, CartLineOption } from '@/lib/cart';
import { MAX_WEIGHT_UNITS, kgPriceCents, weightLabel } from '@/lib/weight';
import type { PublicOptionGroup, PublicProduct } from '@/lib/catalog';
import { pts } from '@/lib/points';
import { KioskSheet, kioskList, kioskTile } from '@/components/kiosk/kiosk-sheet';
import { TouchField } from '@/components/kiosk/touch-keyboard';
import { Sheet } from './sheet';
import { outLabel } from '@/lib/sale-days';

/** Quantidade escolhida de cada opção: optionId -> qtd */
type Picks = Record<string, number>;

export function ProductSheet({
  product,
  groups,
  canOrder,
  allowUnavailable,
  rewardPoints,
  rewardHint = 'escolha o prêmio no pagamento',
  weightInput,
  kiosk,
  onClose,
  onAdd,
}: {
  product: PublicProduct;
  groups: PublicOptionGroup[];
  canOrder: boolean;
  /** painel do gestor: pode vender item marcado como esgotado */
  allowUnavailable?: boolean;
  /** é prêmio do programa de pontos: quantos pontos custa */
  rewardPoints?: number;
  /** como trocar (no totem, é com o atendente) */
  rewardHint?: string;
  /** balcão: campo para digitar as gramas do produto por peso, no lugar de 100 em 100 g */
  weightInput?: (p: { value: number; onChange: (v: number) => void; onEnter: () => void }) => ReactNode;
  /** totem: complementos em área própria, separados da foto */
  kiosk?: boolean;
  onClose: () => void;
  onAdd: (line: Omit<CartLine, 'key'>) => void;
}) {
  const [picks, setPicks] = useState<Picks>({});
  const typedWeight = !!product.soldByWeight && !!weightInput;
  const [quantity, setQuantity] = useState(typedWeight ? 0 : 1);
  const [notes, setNotes] = useState('');

  const groupTotal = (g: PublicOptionGroup) => g.options.reduce((n, o) => n + (picks[o.id] ?? 0), 0);
  const missing = groups.filter((g) => groupTotal(g) < g.minSelect);

  function setPick(g: PublicOptionGroup, optionId: string, qty: number) {
    setPicks((p) => {
      // grupo de escolha única: funciona como "radio"
      if (g.maxSelect === 1) {
        const next = { ...p };
        g.options.forEach((o) => delete next[o.id]);
        if (qty > 0) next[optionId] = 1;
        return next;
      }
      const others = g.options.reduce((n, o) => n + (o.id === optionId ? 0 : (p[o.id] ?? 0)), 0);
      const allowed = Math.max(0, Math.min(qty, g.maxSelect - others));
      const next = { ...p, [optionId]: allowed };
      if (!allowed) delete next[optionId];
      return next;
    });
  }

  const chosen: CartLineOption[] = groups.flatMap((g) =>
    g.options
      .filter((o) => picks[o.id])
      .map((o) => ({ optionId: o.id, groupName: g.name, name: o.name, priceCents: o.priceCents, quantity: picks[o.id] })),
  );
  const byWeight = !!product.soldByWeight;
  const base = product.promoPriceCents ?? product.priceCents;
  const extras = chosen.reduce((n, o) => n + o.priceCents * o.quantity, 0);
  // fracionado: preço de 100 g x porções, complementos uma vez só
  const unit = byWeight ? base : base + extras;
  const total = byWeight ? (quantity ? Math.round(base * quantity) + extras : 0) : unit * quantity;

  function add() {
    if (!quantity) return; // peso ainda não digitado
    // falta escolha obrigatória: o botão ("Continuar") leva até ela
    if (missing.length) {
      document.getElementById(`grp-${missing[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    onAdd({ productId: product.id, name: product.name, imageUrl: product.imageUrl, unitPriceCents: unit, quantity, soldByWeight: byWeight || undefined, notes, options: chosen });
  }

  const info = (
      <div className="flex flex-col gap-1 p-5">
        <h2 className="text-xl font-semibold">{product.name}</h2>
        {product.description && <p className="text-sm text-zinc-600">{product.description}</p>}
        {product.serves && <p className="text-xs text-zinc-500">Serve {product.serves} pessoa(s)</p>}
        <p className="mt-1 font-semibold">
          {product.promoPriceCents != null && <span className="mr-2 text-sm font-normal text-zinc-400 line-through">{formatBRL(product.priceCents)}</span>}
          {!!product.fromCents && <span className="font-normal text-zinc-600">a partir de </span>}
          {product.fromCents === 0 ? 'Escolha as opções abaixo' : formatBRL(product.fromCents ?? product.promoPriceCents ?? product.priceCents)}
          {byWeight && <span className="font-normal text-zinc-600"> / 100 g</span>}
        </p>
        {!!rewardPoints && <p className="text-sm text-zinc-600">Ou leve grátis por {pts(rewardPoints)}: {rewardHint}.</p>}
        {byWeight && (
          <p className="text-xs text-zinc-500">
            {formatBRL(kgPriceCents(product.promoPriceCents ?? product.priceCents))} o quilo · {typedWeight ? 'digite o peso em gramas' : 'escolha de 100 em 100 g'}
          </p>
        )}
      </div>
  );
  const options = (
    <>
      {groups.map((g) => {
        const total = groupTotal(g);
        return (
          <section key={g.id} id={`grp-${g.id}`} className="border-t border-zinc-100">
            <header className={`flex items-center justify-between px-5 py-3 bg-zinc-50`}>
              <div>
                <h3 className="font-medium">{g.name}</h3>
                <p className="text-xs text-zinc-500">
                  {describeGroupRule(g)}
                  {g.maxSelect > 1 && ` · ${total}/${g.maxSelect}`}
                </p>
              </div>
              {g.minSelect > 0 && (
                <span className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${total >= g.minSelect ? 'bg-emerald-100 text-emerald-800' : 'bg-zinc-800 text-white'}`}>
                  {total >= g.minSelect ? 'OK' : 'Obrigatório'}
                </span>
              )}
            </header>
            <ul className={kiosk ? kioskList : 'divide-y divide-zinc-100'}>
              {g.options.map((o) => {
                const qty = picks[o.id] ?? 0;
                const disabled = !o.isAvailable;
                const Row = g.maxSelect === 1 || o.maxQuantity === 1 ? 'label' : 'div';
                const full = g.maxSelect > 1 && total >= g.maxSelect && qty === 0;
                return (
                  <li key={o.id} className={disabled ? 'opacity-50' : ''}>
                    {/* a linha inteira marca a opção, não só a bolinha */}
                    <Row className={`flex h-full items-center gap-3 py-3 ${kiosk ? `px-3 ${kioskTile(qty > 0)}` : 'px-5'} ${Row === 'label' && !disabled && !full ? 'cursor-pointer' : ''}`}>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm">{o.name}</div>
                      {o.description && <div className="text-xs text-zinc-500">{o.description}</div>}
                      {o.priceCents > 0 && <div className="text-sm text-zinc-700">+ {formatBRL(o.priceCents)}</div>}
                      {disabled && <div className="text-xs text-red-600">Indisponível</div>}
                    </div>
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
                    ) : o.maxQuantity === 1 ? (
                      <input
                        type="checkbox"
                        aria-label={o.name}
                        disabled={disabled || full}
                        checked={qty > 0}
                        onChange={(e) => setPick(g, o.id, e.target.checked ? 1 : 0)}
                        className="h-5 w-5 accent-[var(--brand-primary)]"
                      />
                    ) : (
                      <Stepper
                        value={qty}
                        onChange={(v) => setPick(g, o.id, Math.min(v, o.maxQuantity))}
                        disableAdd={disabled || full || qty >= o.maxQuantity || total >= g.maxSelect}
                        label={o.name}
                      />
                    )}
                    </Row>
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
            <TouchField kind="notes" label="Alguma observação?" value={notes} onChange={setNotes} max={200} placeholder="Ex.: tirar a cebola, maionese à parte" className="min-h-16 rounded-lg border border-zinc-300 px-3 py-2" />
          </div>
        ) : (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Alguma observação?</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value.slice(0, 200))}
              placeholder="Ex.: tirar a cebola, maionese à parte"
              className="min-h-16 rounded-lg border border-zinc-300 px-3 py-2 outline-none focus:border-brand"
            />
          </label>
        )}
      </div>

    </>
  );
  const actions = (
    <>
        {typedWeight ? weightInput?.({ value: quantity, onChange: setQuantity, onEnter: add }) : <Stepper
          value={quantity}
          min={1}
          onChange={setQuantity}
          label={byWeight ? 'Peso' : 'Quantidade'}
          disableAdd={quantity >= (byWeight ? MAX_WEIGHT_UNITS : 99)}
          display={byWeight ? weightLabel : undefined}
        />}
        <button
          onClick={add}
          disabled={!quantity || !canOrder || (!product.isAvailable && !allowUnavailable)}
          className="flex min-w-0 flex-1 items-center justify-between rounded-xl bg-brand px-4 py-3 font-medium text-brand-contrast disabled:opacity-50"
        >
          <span className="min-w-0 truncate text-left">
            {!product.isAvailable && !allowUnavailable
              ? outLabel(product)
              : !canOrder
                ? 'Loja fechada'
                : missing.length
                  ? 'Continuar'
                  : product.isAvailable
                    ? 'Adicionar'
                    : 'Adicionar (esgotado)'}
          </span>
          <span className="shrink-0 pl-3">{product.fromCents !== undefined && !total ? '' : formatBRL(total)}</span>
        </button>
    </>
  );

  // eslint-disable-next-line @next/next/no-img-element
  const photo = (className: string) => product.imageUrl && <img src={product.imageUrl} alt="" className={className} />;
  if (kiosk)
    return (
      <KioskSheet label={product.name} photo={photo('h-full w-full object-cover')} info={info} footer={actions} hasOptions={groups.length > 0} onClose={onClose}>
        {options}
      </KioskSheet>
    );
  return (
    <Sheet onClose={onClose} label={product.name}>
      {photo('aspect-video w-full object-cover')}
      {info}
      {options}
      <footer className="sticky bottom-0 flex items-center gap-3 border-t border-zinc-200 bg-white p-4">{actions}</footer>
    </Sheet>
  );
}

export function Stepper({
  value,
  onChange,
  min = 0,
  disableAdd,
  label,
  display,
  removes,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  disableAdd?: boolean;
  label: string;
  /** como mostrar o valor (ex.: fracionado: 3 → "300 g") */
  display?: (v: number) => string;
  /** na última unidade, o botão vira lixeira (tira da sacola) */
  removes?: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center rounded-lg border border-zinc-200" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={removes && value <= 1 ? 'Tirar da sacola' : 'Diminuir'}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        className="flex h-9 w-9 items-center justify-center text-lg text-brand disabled:text-zinc-300"
      >
        {removes && value <= 1 ? <Trash2 aria-hidden className="h-4 w-4" /> : '−'}
      </button>
      <span className={`${display ? 'min-w-14 px-1' : 'w-6'} text-center text-sm font-medium tabular-nums`}>{display ? display(value) : value}</span>
      <button
        type="button"
        aria-label="Aumentar"
        disabled={disableAdd}
        onClick={() => onChange(value + 1)}
        className="h-9 w-9 text-lg text-brand disabled:text-zinc-300"
      >
        +
      </button>
    </div>
  );
}
