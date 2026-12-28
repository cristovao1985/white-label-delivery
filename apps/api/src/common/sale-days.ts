import type { Trx } from '../db/database.service';
import { saleWeekdayAt } from '../stores/opening-hours';

const DAYS = ['no domingo', 'na segunda', 'na terça', 'na quarta', 'na quinta', 'na sexta', 'no sábado'];
/** a semana do cardápio começa na segunda */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** O que veio da tela ou do arquivo: sem repetição e em ordem; nenhum dia ou todos = todos os dias (null). */
export function cleanSaleDays({ value }: { value: unknown }) {
  if (!Array.isArray(value)) return value;
  const days = [...new Set(value)].sort();
  return days.length === 0 || (days.length === 7 && days.every((d) => WEEK.includes(d as number))) ? null : days;
}

/** O produto tem dias certos de venda e este não é um deles. */
export const isOffDay = (saleDays: number[] | null, weekday: number) => !!saleDays?.length && !saleDays.includes(weekday);

/** "na quinta, na sexta e no sábado" */
export function saleDaysText(saleDays: number[]) {
  const names = WEEK.filter((d) => saleDays.includes(d)).map((d) => DAYS[d]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0];
}

/** Dia de venda da loja agora: de madrugada, o turno que começou ontem ainda é de ontem. */
export async function storeSaleDay(trx: Trx, storeId: string) {
  const [store, shifts] = await Promise.all([
    trx.selectFrom('stores').select('timezone').where('id', '=', storeId).executeTakeFirstOrThrow(),
    trx.selectFrom('storeOpeningHours').select(['weekday', 'opensAt', 'closesAt']).where('storeId', '=', storeId).execute(),
  ]);
  return saleWeekdayAt(new Date(), store.timezone, shifts);
}
