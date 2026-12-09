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
