/** Formas que a loja pode aceitar no cardápio online e no robô. */
export const STORE_PAYMENTS = ['pix', 'cash', 'credit_card', 'debit_card', 'voucher'] as const;
export type StorePayment = (typeof STORE_PAYMENTS)[number];

/** Bandeiras de vale que a loja pode marcar (mesma lista do site, em lib/payments.ts). */
export const VOUCHER_BRANDS = ['Alelo', 'Pluxee', 'Ticket', 'VR', 'Ben', 'Caju', 'Flash', 'Swile', 'iFood Benefícios', 'Up', 'Greencard', 'VerdeCard', 'VeroCard', 'LeCard'] as const;

/** A bandeira escrita por alguém ("sodexo", "ticket restaurante") em uma das que existem na lista. */
export function voucherBrand(text: string | null | undefined): string | undefined {
  const words = (s: string) => ` ${s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  const t = words((text ?? '').replace(/sodexo/gi, 'Pluxee'));
  return VOUCHER_BRANDS.find((b) => t.includes(words(b)));
}

const PAYMENT_TEXT: Record<StorePayment, string> = { pix: 'Pix', cash: 'dinheiro', credit_card: 'cartão de crédito', debit_card: 'cartão de débito', voucher: 'vale-refeição' };

/** "Pix, dinheiro e vale-refeição (Alelo, VR)" */
export function paymentsText(store: { paymentMethods: string[]; voucherBrands: string[] }) {
  const list = STORE_PAYMENTS.filter((p) => store.paymentMethods.includes(p)).map((p) =>
    p === 'voucher' && store.voucherBrands.length ? `${PAYMENT_TEXT[p]} (${store.voucherBrands.join(', ')})` : PAYMENT_TEXT[p],
  );
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} e ${list.at(-1)}` : (list[0] ?? '');
}

/** Bandeiras e palavras de vale-refeição / vale-alimentação que os apps de pedido costumam mandar. */
const VOUCHER_TEXT = /vale|refei[çc][ãa]o|alimenta[çc][ãa]o|voucher|ticket|sodexo|pluxee|alelo|\bvr\b|ben ?visa|\bflash\b|caju|swile|verocard|greencard|up ?brasil/i;

/**
 * O pagamento é vale-refeição/alimentação? Olha o código da forma (MEAL_VOUCHER, FOOD_VOUCHER,
 * VOUCHER...) e os textos que vierem junto (descrição, bandeira do cartão).
 */
export function isVoucher(code: string | null | undefined, ...texts: (string | null | undefined)[]) {
  if (String(code ?? '').toUpperCase().includes('VOUCHER')) return true;
  return texts.some((t) => !!t && VOUCHER_TEXT.test(t));
}
