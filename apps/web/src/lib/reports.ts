import type { OrderChannel } from './orders';

export interface TodaySummary {
  day: string;
  cutoffMinutes: number;
  orders: number;
  revenueCents: number;
  avgTicketCents: number;
  cancelled: number;
  cancelledCents: number;
  /** em andamento (pedido, fazendo, entrega) */
  open: number;
}

export interface SalesMetrics {
  orders: number;
  revenueCents: number;
  cancelled: number;
}

export interface SalesReport {
  from: string;
  to: string;
  today: string;
  cutoffMinutes: number;
  days: (SalesMetrics & { day: string })[];
  totals: SalesMetrics & { avgTicketCents: number };
  previous: SalesMetrics & { avgTicketCents: number; from: string; to: string };
  /** source: de qual link veio o pedido do catálogo (instagram, facebook…) */
  byChannel: (SalesMetrics & { channel: OrderChannel; source: string | null })[];
  byType: (SalesMetrics & { type: 'delivery' | 'pickup' | 'dine_in' })[];
  /** 24 posições, hora do relógio da loja */
  byHour: (SalesMetrics & { hour: number })[];
  /** 7 posições (0 = domingo); days = quantas vezes o dia da semana aparece no período */
  byWeekday: (SalesMetrics & { weekday: number; days: number })[];
  /** fracionado: quantity em porções de 100 g; rank = vezes pedido (ordem e barra) */
  topItems: { name: string; quantity: number; revenueCents: number; soldByWeight?: boolean; rank?: number }[];
  /** sabores das categorias com tamanhos e sabores: em quantos itens apareceu (meio a meio conta) */
  topFlavors: { name: string; quantity: number }[];
}

export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** "30/11" ou "seg 30/11" */
export function shortDay(day: string, weekday = false) {
  const d = new Date(`${day}T12:00:00Z`);
  const dm = `${day.slice(8, 10)}/${day.slice(5, 7)}`;
  return weekday ? `${d.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '')} ${dm}` : dm;
}

/** variação percentual em relação ao período anterior (null = sem base de comparação) */
export function change(now: number, before: number) {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}

export function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
