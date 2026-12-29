/**
 * Cores da marca do lojista e as variações para continuarem legíveis em qualquer fundo.
 * Funções puras: usadas no servidor (catálogo) e no navegador (painel).
 */

/** Fundo do menu do painel: sempre o mesmo, qualquer que seja a cor da loja. */
const PANEL_MENU = '#18181b';
const HEX = /^#[0-9a-f]{6}$/i;

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Preto ou branco, o que ler melhor sobre a cor. */
export function contrastColor(hex: string) {
  const [r, g, b] = rgb(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#111111' : '#ffffff';
}

function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste entre duas cores (WCAG): 1 = iguais, 21 = preto no branco. */
export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Aproxima a cor do preto ou do branco só o necessário para ter o contraste pedido sobre o fundo. */
function readable(hex: string, background: string, min: number, toward: '#000000' | '#ffffff') {
  const from = rgb(hex);
  const to = rgb(toward);
  for (let step = 0; step <= 20; step++) {
    const mixed = `#${from.map((v, i) => Math.round(v + ((to[i] - v) * step) / 20).toString(16).padStart(2, '0')).join('')}`;
    if (contrastRatio(mixed, background) >= min) return mixed;
  }
  return toward;
}

/** Variáveis CSS da marca. Cor inválida (ainda sendo digitada) não gera nada. */
export function brandVars(b: { primaryColor: string; secondaryColor: string }): Record<string, string> {
  if (!HEX.test(b.primaryColor) || !HEX.test(b.secondaryColor)) return {};
  // secundária quase branca sumiria nas abas sobre fundo claro
  const selected = contrastRatio(b.secondaryColor, '#ffffff') < 1.3 ? PANEL_MENU : b.secondaryColor;
  return {
    '--brand-primary': b.primaryColor,
    '--brand-contrast': contrastColor(b.primaryColor),
    // links e ícones sobre fundo claro
    '--brand-ink': readable(b.primaryColor, '#ffffff', 4.5, '#000000'),
    // marca da tela aberta no menu escuro
    '--brand-on-dark': readable(b.primaryColor, PANEL_MENU, 3, '#ffffff'),
    '--brand-secondary': b.secondaryColor,
    '--brand-secondary-contrast': contrastColor(b.secondaryColor),
    // aba ou filtro selecionado
    '--brand-selected': selected,
    '--brand-selected-contrast': contrastColor(selected),
  };
}
