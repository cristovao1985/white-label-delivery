import { Camera, MessageCircle, MonitorSmartphone, Phone, ShoppingBag, Store } from 'lucide-react';
import type { ReactNode } from 'react';
import type { OrderChannel } from '@/lib/orders';

/**
 * Ícone de onde veio o pedido (catálogo, balcão, WhatsApp, iFood, 99Food, Quero…), para reconhecer
 * de longe no quadro. Os apps usam a cor e as letras deles (não as logos oficiais).
 */
const ICONS: Record<OrderChannel, { bg: string; fg: string; glyph: ReactNode }> = {
  catalog: { bg: 'bg-brand', fg: 'text-brand-contrast', glyph: <ShoppingBag aria-hidden strokeWidth={2.25} className="h-[60%] w-[60%]" /> },
  counter: { bg: 'bg-zinc-700', fg: 'text-white', glyph: <Store aria-hidden strokeWidth={2.25} className="h-[60%] w-[60%]" /> },
  phone: { bg: 'bg-sky-600', fg: 'text-white', glyph: <Phone aria-hidden strokeWidth={2.25} className="h-[58%] w-[58%]" /> },
  whatsapp: { bg: 'bg-[#25D366]', fg: 'text-white', glyph: <MessageCircle aria-hidden strokeWidth={2.5} className="h-[62%] w-[62%]" /> },
  instagram: {
    bg: 'bg-gradient-to-tr from-amber-400 via-pink-600 to-purple-700',
    fg: 'text-white',
    glyph: <Camera aria-hidden strokeWidth={2.25} className="h-[60%] w-[60%]" />,
  },
  facebook: { bg: 'bg-[#1877F2]', fg: 'text-white', glyph: <span className="text-[0.95em] font-black leading-none">f</span> },
  ifood: { bg: 'bg-[#EA1D2C]', fg: 'text-white', glyph: <span className="text-[0.62em] font-black italic leading-none tracking-tight">iF</span> },
  ninety_nine_food: { bg: 'bg-[#FFDD00]', fg: 'text-zinc-900', glyph: <span className="text-[0.62em] font-black leading-none tracking-tighter">99</span> },
  quero: { bg: 'bg-rose-600', fg: 'text-white', glyph: <span className="text-[0.8em] font-black leading-none">Q</span> },
  rappi: { bg: 'bg-[#FF441F]', fg: 'text-white', glyph: <span className="text-[0.8em] font-black leading-none">R</span> },
  aiqfome: { bg: 'bg-[#7B1FA2]', fg: 'text-white', glyph: <span className="text-[0.62em] font-black leading-none">aí</span> },
  totem: { bg: 'bg-indigo-600', fg: 'text-white', glyph: <MonitorSmartphone aria-hidden strokeWidth={2.25} className="h-[60%] w-[60%]" /> },
  other: { bg: 'bg-zinc-400', fg: 'text-white', glyph: <span className="text-[0.8em] font-black leading-none">?</span> },
};

export function ChannelIcon({ channel, className = 'h-5 w-5 text-[14px]', title }: { channel: OrderChannel; className?: string; title?: string }) {
  const i = ICONS[channel] ?? ICONS.other;
  return (
    <span title={title} className={`inline-flex shrink-0 items-center justify-center rounded-md ${i.bg} ${i.fg} ${className}`}>
      {i.glyph}
    </span>
  );
}
