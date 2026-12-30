'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Banknote, ChartLine, Ellipsis, Handshake, Inbox, LogOut, Mail, MapPinned, Presentation, ShieldCheck, Store } from 'lucide-react';
import { InstallAppButton } from '@/components/install-app';
import { PLATFORM_APP_NAME } from '@/lib/platform-app';

export type PlatformTab = 'requests' | 'tenants' | 'billing' | 'resellers' | 'visits' | 'prospects';

const MAIN: { id: PlatformTab; label: string; icon: typeof Inbox }[] = [
  { id: 'requests', label: 'Solicitações', icon: Inbox },
  { id: 'tenants', label: 'Clientes', icon: Store },
  { id: 'prospects', label: 'Prospecção', icon: MapPinned },
  { id: 'visits', label: 'Visitas', icon: ChartLine },
];

const ITEM = 'flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px]';
const ROW = 'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-base text-zinc-800 hover:bg-zinc-100';

/** Menu do super admin no celular: barra embaixo com o que mais se usa; o resto em "Mais". No computador vale o menu do topo. */
export function PlatformMobileNav({ tab, newRequests, onTab, onMail, onSecurity, onSignOut }: { tab: PlatformTab; newRequests: number; onTab: (t: PlatformTab) => void; onMail: () => void; onSecurity: () => void; onSignOut: () => void }) {
  const [more, setMore] = useState(false);
  const run = (fn: () => void) => () => {
    setMore(false);
    fn();
  };

  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMore(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [more]);

  return (
    <div className="lg:hidden">
      <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-white/10 bg-zinc-900 px-1 pb-[env(safe-area-inset-bottom)] text-white">
        {MAIN.map((t) => (
          <button key={t.id} onClick={() => onTab(t.id)} aria-current={tab === t.id ? 'page' : undefined} className={`${ITEM} ${tab === t.id ? 'font-medium text-brand' : 'text-white/70'}`}>
            <span className="relative">
              <t.icon aria-hidden strokeWidth={1.75} className="h-6 w-6" />
              {t.id === 'requests' && newRequests > 0 && (
                <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-brand px-1 text-center text-[11px] font-semibold leading-4 text-brand-contrast">
                  {newRequests}
                  <span className="sr-only"> novas</span>
                </span>
              )}
            </span>
            {t.label}
          </button>
        ))}
        <button onClick={() => setMore(true)} aria-haspopup="dialog" aria-expanded={more} className={`${ITEM} ${tab === 'resellers' || tab === 'billing' ? 'font-medium text-brand' : 'text-white/70'}`}>
          <Ellipsis aria-hidden strokeWidth={1.75} className="h-6 w-6" />
          Mais
        </button>
      </nav>

      {more && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={(e) => e.target === e.currentTarget && setMore(false)}>
          <div role="dialog" aria-modal="true" aria-label="Mais opções" className="w-full rounded-t-2xl bg-white px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-xl">
            <button autoFocus className={`${ROW} ${tab === 'billing' ? 'bg-zinc-100 font-medium' : ''}`} onClick={run(() => onTab('billing'))}>
              <Banknote aria-hidden strokeWidth={1.75} className="h-5 w-5 text-zinc-500" /> Cobranças
            </button>
            <button className={`${ROW} ${tab === 'resellers' ? 'bg-zinc-100 font-medium' : ''}`} onClick={run(() => onTab('resellers'))}>
              <Handshake aria-hidden strokeWidth={1.75} className="h-5 w-5 text-zinc-500" /> Revendas
            </button>
            <Link href="/plataforma/vendas" className={ROW}>
              <Presentation aria-hidden strokeWidth={1.75} className="h-5 w-5 text-zinc-500" /> Kit de vendas
            </Link>
            <button className={ROW} onClick={run(onMail)}>
              <Mail aria-hidden strokeWidth={1.75} className="h-5 w-5 text-zinc-500" /> E-mail
            </button>
            <button className={ROW} onClick={run(onSecurity)}>
              <ShieldCheck aria-hidden strokeWidth={1.75} className="h-5 w-5 text-zinc-500" /> Segurança
            </button>
            <InstallAppButton appName={PLATFORM_APP_NAME} className={`${ROW} [&_svg]:h-5 [&_svg]:w-5 [&_svg]:text-zinc-500`} />
            <button className={`${ROW} mt-1 border-t border-zinc-100`} onClick={run(onSignOut)}>
              <LogOut aria-hidden strokeWidth={1.75} className="h-5 w-5 text-zinc-500" /> Sair
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
