export interface Shift {
  weekday: number; // 0 = domingo
  opensAt: string; // 'HH:MM' ou 'HH:MM:SS'
  closesAt: string;
}

export interface SpecialDay {
  date: string; // 'YYYY-MM-DD'
  isClosed: boolean;
  opensAt: string | null;
  closesAt: string | null;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

/** Data, dia da semana e minuto do dia no fuso da loja. */
export function localParts(now: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: WEEKDAYS.indexOf(parts.weekday),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function inside(minutes: number, opensAt: string, closesAt: string, fromPreviousDay = false) {
  const open = toMinutes(opensAt);
  const close = toMinutes(closesAt);
  if (close > open) return !fromPreviousDay && minutes >= open && minutes < close;
  // turno que atravessa a meia-noite (ex.: 18:00 -> 02:00)
  return fromPreviousDay ? minutes < close : minutes >= open;
}

/** Dia da semana da venda: de madrugada, o turno de ontem que atravessou a meia-noite ainda conta como ontem. */
export function saleWeekdayAt(now: Date, timeZone: string, shifts: Shift[]): number {
  const { weekday, minutes } = localParts(now, timeZone);
  const yesterday = (weekday + 6) % 7;
  return shifts.some((s) => s.weekday === yesterday && inside(minutes, s.opensAt, s.closesAt, true)) ? yesterday : weekday;
}

export interface NextOpening {
  /** 0 = hoje, 1 = amanhã… (no fuso da loja) */
  inDays: number;
  weekday: number;
  time: string; // 'HH:MM'
}

/** Próxima abertura nos próximos 7 dias, contando os dias especiais (null = sem horário marcado). */
export function nextOpening(now: Date, timeZone: string, shifts: Shift[], specialDays: SpecialDay[] = []): NextOpening | null {
  const today = localParts(now, timeZone);
  const [y, m, d] = today.date.split('-').map(Number);
  for (let inDays = 0; inDays <= 7; inDays++) {
    const weekday = (today.weekday + inDays) % 7;
    const date = new Date(Date.UTC(y, m - 1, d + inDays)).toISOString().slice(0, 10);
    const special = specialDays.find((s) => s.date === date);
    const opens = special ? (special.isClosed || !special.opensAt || !special.closesAt ? [] : [special.opensAt]) : shifts.filter((s) => s.weekday === weekday).map((s) => s.opensAt);
    const time = opens
      .filter((t) => inDays > 0 || toMinutes(t) > today.minutes)
      .sort((a, b) => toMinutes(a) - toMinutes(b))[0];
    if (time) return { inDays, weekday, time: time.slice(0, 5) };
  }
  return null;
}

/** A loja está aberta neste instante? Considera turnos noturnos e exceções (feriados). */
export function isOpenAt(now: Date, timeZone: string, shifts: Shift[], specialDays: SpecialDay[] = []): boolean {
  const { date, weekday, minutes } = localParts(now, timeZone);

  // madrugada: turno de ontem que atravessou a meia-noite ainda vale
  const yesterday = (weekday + 6) % 7;
  const carryOver = shifts.some((s) => s.weekday === yesterday && inside(minutes, s.opensAt, s.closesAt, true));
  if (carryOver) return true;

  const special = specialDays.find((d) => d.date === date);
  if (special) {
    if (special.isClosed || !special.opensAt || !special.closesAt) return false;
    return inside(minutes, special.opensAt, special.closesAt);
  }

  return shifts.some((s) => s.weekday === weekday && inside(minutes, s.opensAt, s.closesAt));
}
