import { Bike, ShoppingBag, UtensilsCrossed, type LucideProps } from 'lucide-react';

/**
 * Ícones de traço (lucide), em cinza-escuro por padrão.
 * Usam a cor do texto (currentColor), então seguem o contexto quando preciso.
 */
export const ICON = 'inline-block h-4 w-4 shrink-0 align-[-3px] text-zinc-700';

export type OrderType = 'delivery' | 'pickup' | 'dine_in';

const TYPE_ICON = { delivery: Bike, pickup: ShoppingBag, dine_in: UtensilsCrossed } as const;

export function OrderTypeIcon({ type, className, ...props }: { type: OrderType } & LucideProps) {
  const Icon = TYPE_ICON[type];
  return <Icon aria-hidden strokeWidth={1.75} className={className ?? ICON} {...props} />;
}

export {
  Bell,
  BellOff,
  Bike,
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
