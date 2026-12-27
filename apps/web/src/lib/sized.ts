/**
 * Categoria "com tamanhos e sabores" (kind 'pizza' no banco): serve para pizza, açaí, sorvete, bebidas, porções…
 * Estes helpers geram os textos da tela a partir do nome do item e do nome das escolhas da categoria.
 */

export type ChoiceLabel = 'Sabor' | 'Produto' | 'Opção';

export const CHOICE_LABELS: ChoiceLabel[] = ['Sabor', 'Produto', 'Opção'];

const PLURAL: Record<string, string> = { Sabor: 'Sabores', Produto: 'Produtos', Opção: 'Opções' };
/** "seu açaí" / "sua pizza": artigo pelo final da palavra (bom o bastante para os casos comuns) */
const FEMININE = /(a|ção|gem|dade)$/i;

export interface SizedCategoryLike {
  name: string;
  itemLabel?: string | null;
  choiceLabel?: string | null;
  sizes?: { maxFlavors: number }[];
}

/** Mesma regra da API: nome do item ou "Pizza" (se a categoria tiver pizza no nome) ou o nome da categoria. */
export function itemLabelOf(c: Pick<SizedCategoryLike, 'name' | 'itemLabel'>) {
  return c.itemLabel?.trim() || (/pizza/i.test(c.name) ? 'Pizza' : c.name);
}

/** O item só muda de tamanho (batata frita P, M e G): um único produto, com o próprio nome do item. */
export function isOnlySize(c: SizedCategoryLike & { products: { name: string }[] }) {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return c.products.length === 1 && same(c.products[0].name, itemLabelOf(c)) && !(c.sizes ?? []).some((s) => s.maxFlavors > 1);
}

export function sizedLabels(c: SizedCategoryLike) {
  const item = itemLabelOf(c);
  const one = c.choiceLabel || 'Sabor';
  const many = PLURAL[one] ?? `${one}s`;
  return {
    /** "Pizza", "Açaí" */
    item,
    /** "Monte sua pizza", "Monte seu açaí" */
    build: `Monte ${FEMININE.test(item) ? 'sua' : 'seu'} ${item.toLowerCase()}`,
    /** "Sabor" / "Sabores" */
    one,
    many,
    /** "1 sabor" / "até 2 sabores" */
    count: (n: number) => (n > 1 ? `até ${n} ${many.toLowerCase()}` : `1 ${one.toLowerCase()}`),
    /** algum tamanho aceita mais de uma escolha (meio a meio)? */
    mixes: (c.sizes ?? []).some((s) => s.maxFlavors > 1),
  };
}

/** Modelos de tamanhos para começar rápido. */
export const SIZE_PRESETS: { label: string; itemLabel: string; choiceLabel: ChoiceLabel; sizes: { name: string; slices: string; maxFlavors: number }[] }[] = [
  {
    label: 'Pizza P, M e G',
    itemLabel: 'Pizza',
    choiceLabel: 'Sabor',
    sizes: [
      { name: 'Pequena', slices: '4', maxFlavors: 1 },
      { name: 'Média', slices: '6', maxFlavors: 2 },
      { name: 'Grande', slices: '8', maxFlavors: 2 },
    ],
  },
  {
    label: 'Copos 300, 500 e 700 ml',
    itemLabel: 'Açaí',
    choiceLabel: 'Sabor',
    sizes: [
      { name: '300 ml', slices: '', maxFlavors: 1 },
      { name: '500 ml', slices: '', maxFlavors: 1 },
      { name: '700 ml', slices: '', maxFlavors: 1 },
    ],
  },
  {
    label: 'Bolas de sorvete 1, 2 e 3',
    itemLabel: 'Sorvete',
    choiceLabel: 'Sabor',
    sizes: [
      { name: '1 bola', slices: '', maxFlavors: 1 },
      { name: '2 bolas', slices: '', maxFlavors: 2 },
      { name: '3 bolas', slices: '', maxFlavors: 3 },
    ],
  },
  {
    label: 'Bebidas Lata, 600 ml e 2 L',
    itemLabel: 'Refrigerante',
    choiceLabel: 'Produto',
    sizes: [
      { name: 'Lata', slices: '', maxFlavors: 1 },
      { name: '600 ml', slices: '', maxFlavors: 1 },
      { name: '2 L', slices: '', maxFlavors: 1 },
    ],
  },
  {
    label: 'Porção Meia e Inteira',
    itemLabel: 'Porção',
    choiceLabel: 'Opção',
    sizes: [
      { name: 'Meia', slices: '', maxFlavors: 1 },
      { name: 'Inteira', slices: '', maxFlavors: 1 },
    ],
  },
];
