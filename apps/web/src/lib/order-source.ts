/**
 * De qual link o cliente veio ao pedir pelo catálogo: ?origem=instagram (ou utm_source=instagram).
 * A loja usa um link marcado em cada rede; o pedido chega com "Catálogo · Instagram" e o relatório separa por rede.
 */

export const SOURCES = [
  { id: 'instagram', label: 'Instagram', hint: 'Bio, posts e Stories' },
  { id: 'facebook', label: 'Facebook', hint: 'Página, posts e anúncios' },
  { id: 'whatsapp', label: 'WhatsApp', hint: 'Status, grupos e lista de transmissão' },
  { id: 'google', label: 'Google', hint: 'Perfil da empresa no Google Maps' },
  { id: 'tiktok', label: 'TikTok', hint: 'Bio e vídeos' },
  { id: 'panfleto', label: 'Panfleto / QR', hint: 'QR impresso no panfleto, cardápio de mesa ou embalagem' },
] as const;

/** só letras minúsculas, números, - e _ (até 30); o resto é ignorado */
export function cleanSource(v: unknown): string | undefined {
  const s = typeof v === 'string' ? v.trim().toLowerCase().slice(0, 30) : '';
  return /^[a-z0-9_-]+$/.test(s) ? s : undefined;
}

/** "instagram" → "Instagram"; marcação própria da loja ("radio-fm") → "Radio fm" */
export function sourceLabel(source: string): string {
  if (source === 'robo') return 'Robô'; // atendente virtual do WhatsApp
  const known = SOURCES.find((s) => s.id === source);
  if (known) return known.label;
  const t = source.replace(/[-_]+/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** link do catálogo com a marcação da rede */
export function withSource(link: string, source: string | undefined) {
  if (!link || !source) return link;
  return `${link}${link.includes('?') ? '&' : '?'}origem=${encodeURIComponent(source)}`;
}

// ---- no navegador do cliente: guarda a marcação até o pedido (vale por 24 h, a última que chegou)

const key = (tenantKey: string) => `dwl.origem.${tenantKey}`;
const TTL = 24 * 60 * 60 * 1000;

/** Lê ?origem= (ou utm_source=) do endereço e guarda para o pedido. */
export function rememberSource(tenantKey: string) {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  const s = cleanSource(params.get('origem') ?? params.get('utm_source'));
  if (!s) return;
  try {
    localStorage.setItem(key(tenantKey), JSON.stringify({ s, t: Date.now() }));
  } catch {
    // navegador sem armazenamento (aba anônima antiga): o pedido sai sem a origem
  }
}

/** A marcação guardada, se ainda vale. */
export function currentSource(tenantKey: string): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const v = JSON.parse(localStorage.getItem(key(tenantKey)) ?? 'null') as { s?: string; t?: number } | null;
    return v?.s && v.t && Date.now() - v.t < TTL ? cleanSource(v.s) : undefined;
  } catch {
    return undefined;
  }
}
