/**
 * WhatsApp como login: guardado só com dígitos e o 55 do Brasil (ex.: 5587999990000).
 * Aceita "(87) 99999-0000", "087 99999-0000", "+55 87 99999-0000"... Devolve null se não for um número válido.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let d = input.replace(/\D/g, '');
  if (d.length === 11 || d.length === 12) d = d.replace(/^0/, ''); // 0 de longa distância
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return /^55\d{10,11}$/.test(d) ? d : null;
}

/** O mesmo celular com e sem o 9 da frente (cadastros antigos podem estar de um jeito ou de outro). */
export function phoneVariants(phone: string): string[] {
  const ddd = phone.slice(0, 4); // 55 + DDD
  const rest = phone.slice(4);
  if (rest.length === 9 && rest.startsWith('9')) return [phone, ddd + rest.slice(1)];
  if (rest.length === 8 && /^[6-9]/.test(rest)) return [phone, `${ddd}9${rest}`];
  return [phone];
}

/** É um e-mail (tem @) ou um telefone? */
export const looksLikeEmail = (login: string) => login.includes('@');

/** Mesmo cliente com ou sem 55 e com ou sem o 9. A extensão usa a mesma regra (attendance.js). */
export function phoneKey(raw?: string | null) {
  const d = (raw ?? '').replace(/\D/g, '');
  if (d.length < 10) return null;
  const local = d.length > 11 && d.startsWith('55') ? d.slice(2) : d;
  return local.length === 11 && local[2] === '9' ? local.slice(0, 2) + local.slice(3) : local;
}
