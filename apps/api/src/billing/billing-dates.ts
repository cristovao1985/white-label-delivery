/** Datas da cobrança como texto AAAA-MM-DD, sempre no dia do Brasil. */
export const todayBr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

export const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Mesmo dia no mês seguinte; mês curto: último dia (31/01 → 28/02 → 31/03). */
export function nextMonth(iso: string, dueDay: number) {
  const [y, m] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(dueDay, last))).toISOString().slice(0, 10);
}

/** "Mensalidade de janeiro de 2027" */
export const monthLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
