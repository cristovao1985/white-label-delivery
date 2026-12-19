/** Formas que a loja pode aceitar no cardápio online, na ordem em que aparecem. */
export const STORE_PAYMENTS = ['pix', 'cash', 'credit_card', 'debit_card', 'voucher'] as const;
export type StorePayment = (typeof STORE_PAYMENTS)[number];

export const PAYMENT_LABELS: Record<StorePayment, string> = {
  cash: 'Dinheiro',
  pix: 'Pix',
  credit_card: 'Cartão de crédito',
  debit_card: 'Cartão de débito',
  voucher: 'Vale-refeição',
};

/** O que vale para quem nunca mexeu (e para a API que ainda não manda o campo). */
export const DEFAULT_PAYMENTS: StorePayment[] = ['pix', 'cash', 'credit_card', 'debit_card'];

/** Bandeiras de vale (mesma lista da API, em common/voucher.ts). */
export const VOUCHER_BRANDS = ['Alelo', 'Pluxee', 'Ticket', 'VR', 'Ben', 'Caju', 'Flash', 'Swile', 'iFood Benefícios', 'Up', 'Greencard', 'VerdeCard', 'VeroCard', 'LeCard'];

export const storePayments = (store: { paymentMethods?: StorePayment[] }) => STORE_PAYMENTS.filter((p) => (store.paymentMethods ?? DEFAULT_PAYMENTS).includes(p));

/** "Pix, dinheiro, cartão e vale-refeição": crédito e débito juntos viram "cartão". */
export function paymentsSummary(store: { paymentMethods?: StorePayment[] }) {
  const list = storePayments(store);
  const both = list.includes('credit_card') && list.includes('debit_card');
  const names = list.flatMap((p) => (p === 'pix' ? ['Pix'] : both && p === 'debit_card' ? [] : both && p === 'credit_card' ? ['cartão'] : [PAYMENT_LABELS[p].toLowerCase()]));
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : (names[0] ?? '');
}
