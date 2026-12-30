/** Só letras e números, maiúsculos (o CNPJ novo pode ter letras). */
export const cleanTaxId = (v: string) => v.toUpperCase().replace(/[^0-9A-Z]/g, '');

const digit = (sum: number) => (sum % 11 < 2 ? 0 : 11 - (sum % 11));

/** CPF ou CNPJ com os dígitos verificadores certos (aceita com ou sem pontuação). */
export function isTaxId(input: string) {
  const v = cleanTaxId(input);
  if (/^(.)\1+$/.test(v)) return false;
  const value = (c: string) => c.charCodeAt(0) - 48;
  if (/^\d{11}$/.test(v)) {
    const check = (n: number) => digit([...v.slice(0, n)].reduce((s, c, i) => s + value(c) * (n + 1 - i), 0));
    return check(9) === value(v[9]) && check(10) === value(v[10]);
  }
  if (/^[0-9A-Z]{12}\d{2}$/.test(v)) {
    // pesos de 2 a 9, da direita para a esquerda
    const check = (n: number) => digit([...v.slice(0, n)].reduce((s, c, i) => s + value(c) * (((n - 1 - i) % 8) + 2), 0));
    return check(12) === value(v[12]) && check(13) === value(v[13]);
  }
  return false;
}
