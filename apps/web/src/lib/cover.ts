/** Capa do catálogo criada no painel: o que o editor manda para a rota /api/capa gerar a imagem. */

export type CoverTemplate = 'fotos' | 'cor' | 'destaque';

/** 2:1 (como aparece no celular); no computador o catálogo mostra a faixa do meio (3:1). */
export const COVER_SIZE = { width: 1600, height: 800 } as const;

export const COVER_TEMPLATES: { id: CoverTemplate; label: string; hint: string; photos: number }[] = [
  { id: 'fotos', label: 'Fotos do cardápio', hint: 'Até 3 fotos de produtos e o texto na cor da marca', photos: 3 },
  { id: 'cor', label: 'Cor da marca', hint: 'Fundo na cor da loja com o texto em destaque', photos: 0 },
  { id: 'destaque', label: 'Foto em destaque', hint: 'Uma foto ocupando a capa, com o texto por cima', photos: 1 },
];

export interface CoverRequest {
  template: CoverTemplate;
  title: string;
  subtitle: string;
  /** cor do fundo / da faixa e a cor de apoio (#rrggbb) */
  primary: string;
  secondary: string;
  /** fotos dos produtos (https:// ou data:image), na ordem escolhida */
  images: string[];
}

export const COVER_LIMITS = { title: 50, subtitle: 70 } as const;
