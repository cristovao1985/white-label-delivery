import { PLATFORM_LOGO_TEXT, PLATFORM_NAME } from '@/lib/platform';

/** Logo da plataforma: "Oxe!" em preto numa caixa amarela. */
export function OxeLogo({ size = 'md', className = '' }: { size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const sizes = { sm: 'h-7 px-2 text-sm', md: 'h-9 px-2.5 text-lg', lg: 'h-14 px-4 text-3xl' };
  return (
    <span
      role="img"
      aria-label={PLATFORM_NAME}
      className={`inline-flex items-center rounded-lg bg-brand font-black italic leading-none tracking-tight text-brand-contrast ${sizes[size]} ${className}`}
    >
      {PLATFORM_LOGO_TEXT}
    </span>
  );
}
