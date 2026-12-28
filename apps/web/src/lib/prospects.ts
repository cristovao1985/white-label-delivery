export type LinkKind = 'none' | 'whatsapp' | 'social' | 'platform' | 'site' | 'ours';
export type Level = 'high' | 'medium' | 'low';

/** sem cardápio próprio = as que mais precisam */
export const NEEDS: LinkKind[] = ['none', 'whatsapp', 'social'];

interface Signals {
  kind: LinkKind;
  platform: string | null;
  /** vazio = cadastrada à mão, sem dados do Google */
  placeId: string | null;
  rating: number | null;
  reviews: number;
  whatsapp: string | null;
}

export function linkLabel(p: Pick<Signals, 'kind' | 'platform'>) {
  if (p.kind === 'none') return 'sem link no Google';
  if (p.kind === 'whatsapp') return 'só WhatsApp';
  if (p.kind === 'social') return 'só rede social ou arquivo';
  if (p.kind === 'platform') return `usa ${p.platform}`;
  if (p.kind === 'ours') return 'já tem loja na Oxe';
  return 'tem site';
}

/** Abaixo disso, a loja pode ser pequena demais ou estar fechada. */
const FEW = 20;

/**
 * Oportunidade: movimento (avaliações), cuidado com o cliente (nota), o que usa hoje e facilidade de contato.
 * Os pesos são um ponto de partida, sem histórico de vendas: rever quando houver lojas ganhas e perdidas suficientes.
 */
export function opportunity(p: Signals): { points: number; level: Level; reason: string } {
  const measured = !!p.placeId;
  const crowd = !measured ? 1 : p.reviews >= 300 ? 3 : p.reviews >= 100 ? 2 : p.reviews >= FEW ? 1 : -2;
  const points = crowd + (measured && p.reviews >= FEW && (p.rating ?? 0) >= 4.3 ? 1 : 0) + (NEEDS.includes(p.kind) ? 3 : p.kind === 'site' ? 1 : 0) + (p.whatsapp ? 1 : 0);
  const reason = [
    !measured ? 'sem dados do Google' : p.reviews === 0 ? 'nenhuma avaliação' : `${p.reviews.toLocaleString('pt-BR')} ${p.reviews === 1 ? 'avaliação' : 'avaliações'}`,
    measured && p.reviews > 0 && p.rating ? `nota ${p.rating.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}` : null,
    // cadastrada à mão: não sabemos o que ela usa
    measured || p.kind !== 'none' ? linkLabel(p) : null,
  ]
    .filter(Boolean)
    .join(', ');
  return { points, level: points >= 7 ? 'high' : points >= 4 ? 'medium' : 'low', reason };
}

/** Quem o vendedor conhece primeiro; depois a oportunidade e o movimento. */
export function byOpportunity<T extends Signals & { knowsOwner: boolean }>(a: T, b: T) {
  return Number(b.knowsOwner) - Number(a.knowsOwner) || opportunity(b).points - opportunity(a).points || b.reviews - a.reviews;
}
