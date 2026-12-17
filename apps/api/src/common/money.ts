/** 1250 → "R$ 12,50" (mensagens ao usuário) */
export const brl = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`;
