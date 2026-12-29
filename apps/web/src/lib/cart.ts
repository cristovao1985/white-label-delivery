'use client';

import { useCallback, useSyncExternalStore } from 'react';

export interface CartLineOption {
  optionId: string;
  groupName: string;
  name: string;
  priceCents: number;
  quantity: number;
}

export interface PizzaPick {
  categoryId: string;
  sizeId: string;
  flavorIds: string[];
}

export interface CartLine {
  key: string;
  /** produto comum (vazio quando é pizza montada) */
  productId: string;
  /** pizza montada: tamanho + sabores */
  pizza?: PizzaPick;
  /** nomes dos sabores para exibir ("½ Calabresa") */
  flavorNames?: string[];
  name: string;
  imageUrl: string | null;
  /** preço base + complementos, por unidade (só para exibição; o servidor recalcula).
   *  Fracionado: só o preço de 100 g (os complementos entram uma vez, em lineTotal). */
  unitPriceCents: number;
  /** unidades; no fracionado, porções de 100 g */
  quantity: number;
  /** vendido a cada 100 g */
  soldByWeight?: boolean;
  notes: string;
  options: CartLineOption[];
}

/** Total da linha: no fracionado, 100 g x porções + complementos uma vez só. */
export function lineTotal(l: Pick<CartLine, 'unitPriceCents' | 'quantity' | 'soldByWeight' | 'options'>) {
  if (!l.soldByWeight) return l.unitPriceCents * l.quantity;
  return Math.round(l.unitPriceCents * l.quantity) + l.options.reduce((n, o) => n + o.priceCents * o.quantity, 0);
}

// Um carrinho por loja, guardado no navegador
const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; value: CartLine[] }>();
const EMPTY: CartLine[] = [];

function read(storageKey: string): CartLine[] {
  const raw = localStorage.getItem(storageKey);
  const hit = cache.get(storageKey);
  if (hit && hit.raw === raw) return hit.value;
  let value: CartLine[] = EMPTY;
  try {
    value = raw ? JSON.parse(raw) : EMPTY;
  } catch {
    value = EMPTY;
  }
  cache.set(storageKey, { raw, value });
  return value;
}

function write(storageKey: string, lines: CartLine[]) {
  if (lines.length) localStorage.setItem(storageKey, JSON.stringify(lines));
  else localStorage.removeItem(storageKey);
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

export function useCart(tenant: string, store: string) {
  const storageKey = `dwl.cart.${tenant}.${store}`;
  const lines = useSyncExternalStore(
    subscribe,
    () => read(storageKey),
    () => EMPTY,
  );

  const add = useCallback(
    (line: Omit<CartLine, 'key'>) => {
      // mesmo produto com as mesmas escolhas e observação: soma a quantidade
      const sig = (l: Omit<CartLine, 'key'>) =>
        JSON.stringify([l.productId, l.pizza ?? null, l.options.map((o) => [o.optionId, o.quantity]), l.notes.trim()]);
      const signature = sig(line);
      const current = read(storageKey);
      const existing = current.find((l) => sig(l) === signature);
      write(
        storageKey,
        existing
          ? current.map((l) => (l === existing ? { ...l, quantity: l.quantity + line.quantity } : l))
          : [...current, { ...line, key: crypto.randomUUID() }],
      );
    },
    [storageKey],
  );

  const setQuantity = useCallback(
    (key: string, quantity: number) => {
      const current = read(storageKey);
      write(
        storageKey,
        quantity <= 0 ? current.filter((l) => l.key !== key) : current.map((l) => (l.key === key ? { ...l, quantity } : l)),
      );
    },
    [storageKey],
  );

  const clear = useCallback(() => write(storageKey, []), [storageKey]);

  // o fracionado conta como 1 item (300 g não são 3 itens)
  const count = lines.reduce((n, l) => n + (l.soldByWeight ? 1 : l.quantity), 0);
  const subtotalCents = lines.reduce((n, l) => n + lineTotal(l), 0);
  return { lines, count, subtotalCents, add, setQuantity, clear };
}

// Dados do cliente lembrados entre pedidos (só neste navegador)
const CUSTOMER_KEY = 'dwl.customer';
export interface SavedCustomer {
  name: string;
  phone: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  reference: string;
  neighborhoodId: string;
  /** o código do bairro só vale na loja do pedido; o nome e a cidade acham o mesmo bairro em outra loja */
  neighborhoodName?: string;
  neighborhoodCity?: string;
}
export const savedCustomer = {
  load(): Partial<SavedCustomer> {
    try {
      return JSON.parse(localStorage.getItem(CUSTOMER_KEY) ?? '{}');
    } catch {
      return {};
    }
  },
  /** Troca só o que veio: um pedido de retirada não apaga o endereço lembrado. */
  save(c: Partial<SavedCustomer>) {
    localStorage.setItem(CUSTOMER_KEY, JSON.stringify({ ...savedCustomer.load(), ...c }));
  },
};

/** Complementos da linha juntos por grupo: "Frutas: Banana, 2x Morango". */
export function optionSummary(options: CartLineOption[]) {
  const by = new Map<string, string[]>();
  for (const o of options) by.set(o.groupName, [...(by.get(o.groupName) ?? []), `${o.quantity > 1 ? `${o.quantity}x ` : ''}${o.name}`]);
  return [...by].map(([group, names]) => ({ group, names: names.join(', ') }));
}
