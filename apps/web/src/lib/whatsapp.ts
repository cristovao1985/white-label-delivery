/**
 * Número no formato do wa.me: só dígitos, com o 55 do Brasil.
 * Aceita "(87) 99999-0000", "87999990000", "+55 87 99999-0000" e "087 99999-0000".
 * Devolve null quando não dá para montar um número válido (curto demais).
 */
export function whatsappNumber(phone: string | null | undefined): string | null {
  let d = (phone ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = d.replace(/^0+/, ''); // 0 de longa distância / operadora
  if (d.length === 10 || d.length === 11) return `55${d}`; // DDD + número
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) return d; // já com o 55
  if (d.length >= 12 && d.length <= 15) return d; // outro país, já com o código
  return null;
}

/** Link do WhatsApp (com mensagem opcional) ou null se o telefone não servir. */
export function whatsappLink(phone: string | null | undefined, text?: string): string | null {
  const n = whatsappNumber(phone);
  if (!n) return null;
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Só os dígitos, para links tel: */
export const phoneDigits = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '');

/** "5587999990000" → "(87) 99999-0000" (para mostrar o login pelo WhatsApp). */
export function formatPhone(phone: string | null | undefined): string {
  const d = phoneDigits(phone).replace(/^55(?=\d{10,11}$)/, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return phone ?? '';
}

/** Linhas de acesso para a mensagem ao cliente: como ele entra (WhatsApp e/ou e-mail). */
export function loginLines(email: string | null | undefined, phone: string | null | undefined): string {
  return [phone && `WhatsApp (login): ${formatPhone(phone)}`, email && `E-mail (login): ${email}`].filter(Boolean).join('\n');
}
