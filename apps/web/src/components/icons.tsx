import type { SVGProps } from 'react';
import { Motorbike, ShoppingBag, Utensils, type LucideProps } from 'lucide-react';

/**
 * Ícones de traço (lucide), em cinza-escuro por padrão.
 * Usam a cor do texto (currentColor), então seguem o contexto quando preciso.
 */
export const ICON = 'inline-block h-4 w-4 shrink-0 align-[-3px] text-zinc-700';

export type OrderType = 'delivery' | 'pickup' | 'dine_in';

const TYPE_ICON = { delivery: Motorbike, pickup: ShoppingBag, dine_in: Utensils } as const;

export function OrderTypeIcon({ type, className, ...props }: { type: OrderType } & LucideProps) {
  const Icon = TYPE_ICON[type];
  return <Icon aria-hidden strokeWidth={1.75} className={className ?? ICON} {...props} />;
}

/** Capacete de moto, de lado (o lucide não tem): despachar e entregador. */
export function Helmet({ strokeWidth = 2, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M20.6 10.5A9 9 0 0 0 3 13v4a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-1" />
      <path d="M20.6 10.5H13a2.75 2.75 0 0 0 0 5.5h8z" />
    </svg>
  );
}

export {
  Bell,
  BellOff,
  Motorbike,
  Check,
  Clock,
  MapPin,
  Navigation,
  Route,
  MessageCircle,
  Phone,
  Printer,
  Receipt,
  ShoppingBag,
  StickyNote,
  TriangleAlert,
  UtensilsCrossed,
} from 'lucide-react';
