/** Dias da semana em que o produto é vendido (0 = domingo … 6 = sábado), na ordem do cardápio: segunda primeiro. */
export const WEEK_DAYS = [
  { day: 1, short: 'seg', name: 'Segunda' },
  { day: 2, short: 'ter', name: 'Terça' },
  { day: 3, short: 'qua', name: 'Quarta' },
  { day: 4, short: 'qui', name: 'Quinta' },
  { day: 5, short: 'sex', name: 'Sexta' },
  { day: 6, short: 'sáb', name: 'Sábado' },
  { day: 0, short: 'dom', name: 'Domingo' },
];

type Dated = { isAvailable: boolean; saleDays?: number[] | null; offToday?: boolean };

/** "Só qui, sex e sáb" */
export function saleDaysLabel(days: number[] | null | undefined) {
  if (!days?.length) return '';
  const names = WEEK_DAYS.filter((d) => days.includes(d.day)).map((d) => d.short);
  return `Só ${names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0]}`;
}

/** Por que não dá para pedir: "Só qui, sex e sáb" fora do dia, ou "Esgotado". */
export const outLabel = (p: Dated) => (p.offToday ? saleDaysLabel(p.saleDays) : 'Esgotado');

/** Dá para pedir agora (nem esgotado, nem fora do dia de venda). */
export const sellsNow = (p: Dated) => p.isAvailable && !p.offToday;

/** Planilha: "qui, sex, sáb" → [4, 5, 6]; vazio = todos os dias (null); undefined = não entendi. */
export function parseSaleDays(text: string): number[] | null | undefined {
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = plain(text).split(/[^a-z]+/).filter((w) => w && w !== 'e' && w !== 'feira');
  if (!words.length || words.join(' ') === 'todos') return null;
  const days = words.map((w) => WEEK_DAYS.find((d) => w === plain(d.short) || w === plain(d.name))?.day);
  if (days.some((d) => d === undefined)) return undefined;
  const unique = [...new Set(days as number[])];
  return unique.length === 7 ? null : unique;
}
