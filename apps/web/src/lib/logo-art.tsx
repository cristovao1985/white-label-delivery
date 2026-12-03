import { PLATFORM_LOGO_SUB, PLATFORM_LOGO_TEXT } from './platform';

export const LOGO_YELLOW = '#FFCC00';
export const LOGO_INK = '#111111';

/**
 * Logo para imagens geradas no servidor (next/og): quadrado amarelo de cantos arredondados,
 * "Oxe!" grande e "Delivery" embaixo, em preto e centralizados.
 * inverse: fundo preto com texto amarelo (para fundos amarelos).
 */
export function LogoArt({ size, inverse = false }: { size: number; inverse?: boolean }) {
  const bg = inverse ? LOGO_INK : LOGO_YELLOW;
  const ink = inverse ? LOGO_YELLOW : LOGO_INK;
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: size * 0.22,
        background: bg,
        color: ink,
        fontFamily: 'Inter',
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', fontSize: size * 0.34, fontWeight: 900, letterSpacing: -size * 0.008, lineHeight: 1, transform: 'skewX(-9deg)', marginTop: -size * 0.03 }}>
        {PLATFORM_LOGO_TEXT}
      </div>
      <div style={{ display: 'flex', fontSize: size * 0.125, fontWeight: 700, letterSpacing: size * 0.002, lineHeight: 1, marginTop: size * 0.025 }}>
        {PLATFORM_LOGO_SUB}
      </div>
    </div>
  );
}
