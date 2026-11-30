import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { PLATFORM_NAME } from '@/lib/platform';

/** Cor da plataforma no marketplace e na landing (as lojas continuam com a cor de cada cliente). */
const PLATFORM_COLOR = process.env.NEXT_PUBLIC_PLATFORM_COLOR ?? '#ea580c';

export function Logo({ className = '' }: { className?: string }) {
  return (
    <Link href="/" className={`flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-sm font-bold text-white">{PLATFORM_NAME.charAt(0)}</span>
      <span>{PLATFORM_NAME}</span>
    </Link>
  );
}

/** Cabeçalho e rodapé do site público (marketplace e página para empresas). */
export function SiteShell({ children, nav }: { children: ReactNode; nav?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-white text-zinc-900" style={{ '--brand-primary': PLATFORM_COLOR, '--brand-contrast': '#ffffff' } as CSSProperties}>
      <header className="sticky top-0 z-30 border-b border-zinc-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
          <Logo />
          <div className="ml-auto flex items-center gap-1 text-sm sm:gap-2">
            {nav}
            <Link href="/para-empresas" className="hidden rounded-lg px-3 py-2 font-medium text-zinc-700 hover:bg-zinc-100 sm:block">
              Para empresas
            </Link>
            <Link href="/entrar" className="rounded-lg px-3 py-2 font-medium text-zinc-700 hover:bg-zinc-100">
              Área do lojista
            </Link>
          </div>
        </div>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="border-t border-zinc-100 bg-zinc-50">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-zinc-500 sm:flex-row sm:items-center">
          <Logo className="text-zinc-800" />
          <nav className="flex flex-wrap gap-x-5 gap-y-2 sm:ml-auto">
            <Link href="/" className="hover:text-zinc-800">
              Pedir delivery
            </Link>
            <Link href="/para-empresas" className="hover:text-zinc-800">
              Para empresas
            </Link>
            <Link href="/para-empresas#solicitar" className="hover:text-zinc-800">
              Solicitar acesso
            </Link>
            <Link href="/entrar" className="hover:text-zinc-800">
              Área do lojista
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
