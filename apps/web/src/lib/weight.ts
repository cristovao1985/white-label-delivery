/**
 * Produto fracionado (vendido a cada 100 g): o preço é o de 100 g e a quantidade conta porções de
 * 100 g (quantidade 3 = 300 g). Estas funções só mudam como a quantidade aparece.
 */

/** passo do produto fracionado, em gramas */
export const WEIGHT_STEP_G = 100;
/** maior quantidade de um item fracionado: 500 x 100 g = 50 kg (o servidor confere) */
export const MAX_WEIGHT_UNITS = 500;

/** 3 → "300 g"; 10 → "1 kg"; 12 → "1,2 kg"; 3,47 → "347 g" (peso exato, lançado no balcão) */
export function weightLabel(units: number) {
  const grams = Math.round(units * WEIGHT_STEP_G);
  if (grams < 1000) return `${grams} g`;
  return `${(grams / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} kg`;
}

/** Quantidade de um item: "2x" ou, no fracionado, "300 g". */
export function qtyLabel(quantity: number, soldByWeight?: boolean | null) {
  return soldByWeight ? weightLabel(quantity) : `${quantity}x`;
}

/** Preço do quilo a partir do preço de 100 g. */
export const kgPriceCents = (per100gCents: number) => per100gCents * 10;
