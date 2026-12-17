import { Bot, MapPin, MonitorSmartphone, Music2, Phone, QrCode, ShoppingBag, Store } from 'lucide-react';
import type { ReactNode } from 'react';
import type { OrderChannel } from '@/lib/orders';

/**
 * Ícone de onde veio o pedido (catálogo, balcão, WhatsApp, iFood, 99Food, Quero…), para reconhecer
 * de longe no quadro. Desenhos próprios, com a cor de cada app (não são as logos oficiais).
 */
const draw = (children: ReactNode) => (
  <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-[66%] w-[66%]">
    {children}
  </svg>
);
/** letras desenhadas em SVG: acompanham o tamanho do ícone */
const letters = (text: string, size: number, extra: { italic?: boolean; spacing?: number } = {}) => (
  <svg aria-hidden viewBox="0 0 24 24" className="h-full w-full">
    <text
      x="12"
      y="11.6"
      textAnchor="middle"
      dominantBaseline="central"
      fill="currentColor"
      fontSize={size}
      fontWeight={900}
      fontStyle={extra.italic ? 'italic' : undefined}
      letterSpacing={extra.spacing}
    >
      {text}
    </text>
  </svg>
);
const lucide = { 'aria-hidden': true, strokeWidth: 2, className: 'h-[58%] w-[58%]' } as const;

type Look = { bg: string; fg: string; glyph: ReactNode };
const ICONS: Record<OrderChannel, Look> = {
  catalog: { bg: 'bg-brand', fg: 'text-brand-contrast', glyph: <ShoppingBag {...lucide} /> },
  counter: { bg: 'bg-zinc-700', fg: 'text-white', glyph: <Store {...lucide} /> },
  phone: { bg: 'bg-sky-600', fg: 'text-white', glyph: <Phone {...lucide} /> },
  whatsapp: {
    bg: 'bg-[#1FAF55]',
    fg: 'text-white',
    // balão com o telefone dentro
    glyph: draw(
      <>
        <path d="M3 21l1.5-4.6A9 9 0 1 1 8 19.7z" />
        <path
          d="M9.1 7.6c.3-.3.8-.3 1 .1l.8 1.6c.1.3.1.6-.1.8l-.6.7c.6 1.2 1.6 2.2 2.8 2.8l.8-.7c.2-.2.5-.2.8-.1l1.6.8c.4.2.4.7.1 1-.8 1-2 1.3-3.1.9a8.4 8.4 0 0 1-4.9-4.9c-.4-1.1-.1-2.3.8-3z"
          fill="currentColor"
          stroke="none"
        />
      </>,
    ),
  },
  instagram: {
    bg: 'bg-gradient-to-tr from-amber-400 via-pink-600 to-purple-700',
    fg: 'text-white',
    glyph: draw(
      <>
        <rect x="3" y="3" width="18" height="18" rx="5.5" />
        <circle cx="12" cy="12" r="4.2" />
        <circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" stroke="none" />
      </>,
    ),
  },
  facebook: {
    bg: 'bg-[#1877F2]',
    fg: 'text-white',
    glyph: draw(<path d="M13.5 22v-8.5h3l.5-3.5h-3.5V7.8c0-1.1.5-1.8 1.9-1.8H17V2.9C16.6 2.8 15.7 2.7 14.7 2.7c-2.9 0-4.7 1.7-4.7 4.7V10H7v3.5h3V22z" fill="currentColor" stroke="none" />),
  },
  ifood: { bg: 'bg-[#EA1D2C]', fg: 'text-white', glyph: letters('iF', 14, { italic: true, spacing: -0.5 }) },
  ninety_nine_food: { bg: 'bg-[#FFDD00]', fg: 'text-zinc-900', glyph: letters('99', 13.5, { spacing: -0.8 }) },
  quero: { bg: 'bg-rose-600', fg: 'text-white', glyph: letters('Q', 16) },
  rappi: { bg: 'bg-[#E8380F]', fg: 'text-white', glyph: letters('R', 16, { italic: true }) },
  aiqfome: { bg: 'bg-[#7B1FA2]', fg: 'text-white', glyph: letters('aiq', 11, { spacing: -0.5 }) },
  totem: { bg: 'bg-indigo-600', fg: 'text-white', glyph: <MonitorSmartphone {...lucide} /> },
  other: { bg: 'bg-zinc-500', fg: 'text-white', glyph: letters('?', 15) },
};

/** Selo no canto: de qual link do catálogo a pessoa veio, ou que foi o robô que atendeu. */
const SOURCES: Record<string, Look> = {
  instagram: ICONS.instagram,
  facebook: ICONS.facebook,
  whatsapp: ICONS.whatsapp,
  google: { bg: 'bg-[#1A73E8]', fg: 'text-white', glyph: <MapPin {...lucide} strokeWidth={2.5} /> },
  tiktok: { bg: 'bg-black', fg: 'text-white', glyph: <Music2 {...lucide} strokeWidth={2.5} /> },
  panfleto: { bg: 'bg-zinc-700', fg: 'text-white', glyph: <QrCode {...lucide} strokeWidth={2.5} /> },
  robo: { bg: 'bg-zinc-900', fg: 'text-white', glyph: <Bot {...lucide} strokeWidth={2.5} className="h-[72%] w-[72%]" /> },
};

const SIZE = { sm: 'h-5 w-5 rounded-md', md: 'h-6 w-6 rounded-lg', lg: 'h-10 w-10 rounded-xl' } as const;

export function ChannelIcon({ channel, source, size = 'md', title }: { channel: OrderChannel; source?: string | null; size?: keyof typeof SIZE; title?: string }) {
  const i = ICONS[channel] ?? ICONS.other;
  // no ícone pequeno o selo não daria para ler
  const from = size === 'lg' && source && source !== channel ? SOURCES[source] : undefined;
  return (
    <span title={title} data-channel={channel} className={`relative inline-flex shrink-0 items-center justify-center ${SIZE[size]} ${i.bg} ${i.fg}`}>
      {i.glyph}
      {from && (
        <span className={`absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-full ring-2 ring-white ${from.bg} ${from.fg}`}>{from.glyph}</span>
      )}
    </span>
  );
}
