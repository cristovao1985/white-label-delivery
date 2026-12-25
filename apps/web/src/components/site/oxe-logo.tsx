import { PLATFORM_LOGO_SUB, PLATFORM_LOGO_TEXT, PLATFORM_NAME } from '@/lib/platform';

const SIZES = { sm: 44, md: 60, lg: 112, xl: 160 } as const;

/**
 * Logo da plataforma: quadrado amarelo de cantos arredondados, com "Oxe!" e "Delivery" embaixo, em preto, centralizados.
 * inverse: fundo preto com texto amarelo (para fundos amarelos).
 */
export function OxeLogo({ size = 'md', inverse = false, className = '' }: { size?: keyof typeof SIZES | number; inverse?: boolean; className?: string }) {
  const d = typeof size === 'number' ? size : SIZES[size];
  return (
    <span
      role="img"
      aria-label={PLATFORM_NAME}
      style={{ width: d, height: d, borderRadius: d * 0.22 }}
      className={`inline-flex shrink-0 select-none flex-col items-center justify-center leading-none ${inverse ? 'bg-zinc-900 text-[#FFCC00]' : 'bg-[#FFCC00] text-zinc-900'} ${className}`}
    >
      <span aria-hidden className="font-black italic tracking-tight" style={{ fontSize: d * 0.34, marginTop: -d * 0.03 }}>
        {PLATFORM_LOGO_TEXT}
      </span>
      <span aria-hidden className="font-bold" style={{ fontSize: d * 0.125, marginTop: d * 0.025 }}>
        {PLATFORM_LOGO_SUB}
      </span>
    </span>
  );
}
