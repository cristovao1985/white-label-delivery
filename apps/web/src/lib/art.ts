/** Artes para redes sociais: o que o painel manda para a rota /api/arte gerar o PNG. */

export type ArtTemplate = 'produto' | 'promocao' | 'cupom' | 'frete';
export type ArtFormat = 'feed' | 'story';

export const ART_SIZE: Record<ArtFormat, { width: number; height: number; label: string; hint: string }> = {
  feed: { width: 1080, height: 1080, label: 'Feed (quadrado)', hint: 'Instagram e Facebook' },
  story: { width: 1080, height: 1920, label: 'Stories / Status', hint: 'Stories e Status do WhatsApp' },
};

export const ART_TEMPLATES: { id: ArtTemplate; label: string; hint: string }[] = [
  { id: 'produto', label: 'Produto em destaque', hint: 'Foto grande, nome e preço' },
  { id: 'promocao', label: 'Promoção', hint: 'De / por, com o desconto' },
  { id: 'cupom', label: 'Cupom', hint: 'Código em destaque e a regra' },
  { id: 'frete', label: 'Frete grátis', hint: 'Chamada grande para entrega' },
];

export interface ArtRequest {
  template: ArtTemplate;
  format: ArtFormat;
  brand: { name: string; primary: string; secondary: string; logoUrl?: string | null };
  title: string;
  subtitle?: string;
  cta: string;
  imageUrl?: string | null;
  /** centavos */
  priceCents?: number | null;
  oldPriceCents?: number | null;
  code?: string;
  validity?: string;
  /** link do catálogo (vira QR Code) */
  link: string;
  showQr: boolean;
}

export const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
