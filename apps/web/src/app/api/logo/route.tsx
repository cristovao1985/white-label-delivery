import { ImageResponse } from 'next/og';
import { LogoArt, LOGO_INK, LOGO_YELLOW } from '@/lib/logo-art';
import { loadOgFonts } from '@/lib/og-fonts';

/**
 * GET /api/logo → PNG da logo (quadrada, cantos arredondados) (ícones dos apps e arquivos para redes sociais).
 *   size: lado da imagem em px (64 a 2048, padrão 1080)
 *   bg:   none (fundo transparente) | brand (amarelo inteiro, bom para foto de perfil) | dark | white
 *   pad:  respiro em volta da logo, fração do lado (0 a 0.4)
 *   inverse=1: logo preta com texto amarelo
 */
const BG: Record<string, string> = { brand: LOGO_YELLOW, dark: LOGO_INK, white: '#FFFFFF' };

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const size = Math.min(2048, Math.max(64, Math.round(Number(q.get('size')) || 1080)));
  const bg = BG[q.get('bg') ?? ''] ?? 'transparent';
  const pad = Math.min(0.4, Math.max(0, Number(q.get('pad')) || 0));
  const circle = Math.round(size * (1 - pad * 2));
  const inverse = q.get('inverse') === '1';
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: size, height: size, alignItems: 'center', justifyContent: 'center', background: bg }}>
        <LogoArt size={circle} inverse={inverse} />
      </div>
    ),
    { width: size, height: size, fonts: await loadOgFonts(), headers: { 'cache-control': 'public, max-age=86400' } },
  );
}
