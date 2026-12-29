'use client';

import { useSyncExternalStore } from 'react';
import { pizzaBasePrice } from '@/components/catalog/pizza-sheet';
import type { CartLine } from './cart';
import type { OrderStatus, PublicMenu } from './catalog';
import { qtyLabel } from './weight';

/**
 * "Meus pedidos": os pedidos feitos neste aparelho, por marca (só no navegador).
 * Assim o cliente volta ao acompanhamento mesmo se fechar a página, e pode pedir de novo.
 */
export interface MyOrder {
  id: string;
  number: number;
  storeSlug: string;
  storeName: string;
  /** nome da marca (a unidade pode se chamar só "Matriz"); vazio em pedido antigo */
  brandName?: string;
  placedAt: string;
  totalCents: number;
  status: OrderStatus;
  /** previsão de entrega ou retirada, quando a loja já informou */
  dueAt?: string | null;
  type: 'delivery' | 'pickup' | 'dine_in';
  /** resumo para a lista: "2x X-Burguer, 1x Coca-Cola" */
  summary: string;
  /** itens como estavam na sacola (para "Pedir de novo"); vazio se o pedido foi aberto só pelo link */
  lines: CartLine[];
}

/** cardápio aberto com ?repetir={pedido}: põe na sacola os itens daquele pedido */
export const REORDER_PARAM = 'repetir';

const MAX = 20;
const KEEP_DAYS = 90;
/** pedido "em andamento" há mais tempo que isso já não aparece na faixa (a loja esqueceu de finalizar) */
const ACTIVE_HOURS = 12;

const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; value: MyOrder[] }>();
const EMPTY: MyOrder[] = [];
const storageKey = (tenant: string) => `dwl.orders.${tenant}`;

function read(tenant: string): MyOrder[] {
  const key = storageKey(tenant);
  const raw = localStorage.getItem(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value;
  let value: MyOrder[] = EMPTY;
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    value = Array.isArray(parsed) ? parsed : EMPTY;
  } catch {
    value = EMPTY;
  }
  cache.set(key, { raw, value });
  return value;
}

/** Últimas entregas pedidas neste aparelho, em qualquer loja (mais novas primeiro). */
export function recentDeliveries(max: number) {
  const prefix = storageKey('');
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .flatMap((k) => read(k.slice(prefix.length)).map((o) => ({ tenant: k.slice(prefix.length), id: o.id, type: o.type, placedAt: o.placedAt })))
    .filter((o) => o.type === 'delivery')
    .sort((a, b) => b.placedAt.localeCompare(a.placedAt))
    .slice(0, max);
}

function write(tenant: string, orders: MyOrder[]) {
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  const kept = orders
    .filter((o) => new Date(o.placedAt).getTime() > cutoff)
    .sort((a, b) => b.placedAt.localeCompare(a.placedAt))
    .slice(0, MAX);
  try {
    localStorage.setItem(storageKey(tenant), JSON.stringify(kept));
  } catch {
    // navegador sem espaço ou em modo restrito: segue sem lembrar
  }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener('storage', cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', cb);
  };
}

export type TenantOrder = MyOrder & { tenant: string };
const NONE: TenantOrder[] = [];
let all: { sig: string; value: TenantOrder[] } = { sig: '', value: NONE };

/** Todos os pedidos deste aparelho, em qualquer loja (mais novos primeiro). */
function readAll(): TenantOrder[] {
  const prefix = storageKey('');
  const keys = Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .sort();
  const sig = keys.map((k) => `${k}=${localStorage.getItem(k)}`).join('\n');
  if (sig !== all.sig) {
    const value = keys.flatMap((k) => read(k.slice(prefix.length)).map((o) => ({ ...o, tenant: k.slice(prefix.length) })));
    all = { sig, value: value.sort((a, b) => b.placedAt.localeCompare(a.placedAt)) };
  }
  return all.value;
}

export function useAllOrders() {
  return useSyncExternalStore(subscribe, readAll, () => NONE);
}

export function useMyOrders(tenant: string) {
  return useSyncExternalStore(
    subscribe,
    () => read(tenant),
    () => EMPTY,
  );
}

export const myOrders = {
  find: (tenant: string, id: string) => read(tenant).find((o) => o.id === id),
  /** grava ou atualiza (mantém os itens da sacola já guardados quando a atualização não traz) */
  save(tenant: string, order: Omit<MyOrder, 'lines'> & { lines?: CartLine[] }) {
    const current = read(tenant);
    const prev = current.find((o) => o.id === order.id);
    const next: MyOrder = {
      ...prev,
      ...order,
      // o resumo da sacola tem os sabores da pizza; o do servidor, não
      summary: prev?.lines.length ? prev.summary : order.summary,
      lines: order.lines?.length ? order.lines : (prev?.lines ?? []) };
    if (prev && JSON.stringify(prev) === JSON.stringify(next)) return;
    write(tenant, [next, ...current.filter((o) => o.id !== order.id)]);
  },
  setStatus(tenant: string, id: string, status: OrderStatus, dueAt: string | null = null) {
    const current = read(tenant);
    if (!current.some((o) => o.id === id && (o.status !== status || (o.dueAt ?? null) !== dueAt))) return;
    write(tenant, current.map((o) => (o.id === id ? { ...o, status, dueAt } : o)));
  },
};

export const isActive = (o: Pick<MyOrder, 'status' | 'placedAt'>) =>
  (o.status === 'placed' || o.status === 'preparing' || o.status === 'dispatch') &&
  Date.now() - new Date(o.placedAt).getTime() < ACTIVE_HOURS * 3_600_000;

export function statusText(o: Pick<MyOrder, 'status' | 'type'>) {
  switch (o.status) {
    case 'placed':
      return 'Pedido recebido';
    case 'preparing':
      return 'Em preparo';
    case 'dispatch':
      return o.type === 'delivery' ? 'Saiu para entrega' : 'Pronto para retirar';
    case 'completed':
      return o.type === 'delivery' ? 'Entregue' : 'Finalizado';
    default:
      return 'Cancelado';
  }
}

export function summarize(items: { quantity: number; name: string; soldByWeight?: boolean | null }[]) {
  return items.map((i) => `${qtyLabel(i.quantity, i.soldByWeight)} ${i.name}`).join(', ');
}

/**
 * "Pedir de novo": confere os itens com o cardápio de hoje.
 * Recalcula os preços e deixa de fora o que saiu do cardápio, esgotou ou mudou de complemento.
 */
export function repriceLines(lines: CartLine[], menu: PublicMenu): { lines: Omit<CartLine, 'key'>[]; dropped: string[] } {
  const groups = new Map(menu.optionGroups.map((g) => [g.id, g]));
  const ok: Omit<CartLine, 'key'>[] = [];
  const dropped: string[] = [];

  for (const line of lines) {
    const label = line.flavorNames?.length ? `${line.name} (${line.flavorNames.join(', ')})` : line.name;
    const priced = line.pizza ? pricePizza(line, menu, groups) : priceProduct(line, menu, groups);
    if (priced) ok.push(priced);
    else dropped.push(label);
  }
  return { lines: ok, dropped };
}

type Groups = Map<string, PublicMenu['optionGroups'][number]>;

function priceOptions(line: CartLine, allowed: Set<string>, groups: Groups, sizeId?: string) {
  const out: CartLine['options'] = [];
  for (const o of line.options) {
    let found: { priceCents: number; name: string; groupName: string } | null = null;
    for (const gid of allowed) {
      const g = groups.get(gid);
      const opt = g?.options.find((x) => x.id === o.optionId && x.isAvailable);
      if (g && opt) {
        found = { priceCents: sizeId ? (opt.sizePrices?.[sizeId] ?? opt.priceCents) : opt.priceCents, name: opt.name, groupName: g.name };
        break;
      }
    }
    if (!found) return null;
    out.push({ ...o, ...found });
  }
  // escolhas obrigatórias continuam atendidas?
  for (const gid of allowed) {
    const g = groups.get(gid);
    if (!g || g.minSelect === 0) continue;
    const ids = new Set(g.options.map((x) => x.id));
    const picked = out.filter((o) => ids.has(o.optionId)).reduce((n, o) => n + o.quantity, 0);
    if (picked < g.minSelect) return null;
  }
  return out;
}

function priceProduct(line: CartLine, menu: PublicMenu, groups: Groups): Omit<CartLine, 'key'> | null {
  const product = menu.categories
    .filter((c) => c.kind !== 'pizza')
    .flatMap((c) => c.products)
    .find((p) => p.id === line.productId);
  if (!product?.isAvailable) return null;
  const options = priceOptions(line, new Set(product.optionGroupIds), groups);
  if (!options) return null;
  const base = product.promoPriceCents ?? product.priceCents;
  // fracionado: a linha guarda só o preço de 100 g (complementos entram uma vez, em lineTotal)
  const unit = product.soldByWeight ? base : base + options.reduce((n, o) => n + o.priceCents * o.quantity, 0);
  const rest = stripKey(line);
  // repetir um pedido do balcão (347 g): no aplicativo o peso é de 100 em 100 g
  if (product.soldByWeight) rest.quantity = Math.max(1, Math.round(rest.quantity));
  return { ...rest, name: product.name, imageUrl: product.imageUrl, unitPriceCents: unit, soldByWeight: product.soldByWeight || undefined, options };
}

function pricePizza(line: CartLine, menu: PublicMenu, groups: Groups): Omit<CartLine, 'key'> | null {
  const pick = line.pizza!;
  const cat = menu.categories.find((c) => c.id === pick.categoryId && c.kind === 'pizza');
  const size = cat?.sizes?.find((s) => s.id === pick.sizeId);
  if (!cat || !size || pick.flavorIds.length > size.maxFlavors) return null;
  const flavors = pick.flavorIds.map((id) => cat.products.find((p) => p.id === id));
  const prices: number[] = [];
  for (const f of flavors) {
    const price = f?.isAvailable ? f.sizePrices?.[size.id] : undefined;
    if (price === undefined) return null;
    prices.push(price);
  }
  const options = priceOptions(line, new Set(cat.categoryGroupIds ?? []), groups, size.id);
  if (!options) return null;
  const unit = pizzaBasePrice(prices, menu.store.pizzaPricing) + options.reduce((n, o) => n + o.priceCents * o.quantity, 0);
  const rest = stripKey(line);
  return { ...rest, unitPriceCents: unit, options };
}

function stripKey(line: CartLine): Omit<CartLine, 'key'> {
  const copy: Partial<CartLine> = { ...line };
  delete copy.key;
  return copy as Omit<CartLine, 'key'>;
}
