/** Mensalidade da plataforma: tipos e textos usados no painel do lojista e no super admin. */
export interface Invoice {
  id: string;
  number: number;
  description: string;
  /** AAAA-MM-DD */
  dueDate: string;
  amountCents: number;
  status: 'open' | 'paid' | 'cancelled';
  paidAt: string | null;
  paidWith: 'pix' | 'boleto' | 'credit_card' | 'manual' | null;
  /** false: cobrança com a chave de teste, sem dinheiro de verdade */
  livemode: boolean | null;
  chargeMethod: string | null;
  chargeStatus: string | null;
}

export interface Payer {
  legalName: string | null;
  document: string | null;
  email: string | null;
  phone: string | null;
  zipCode: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
}

export type PaymentLink = { url: string } | { paid: true };

/** Avisa o menu e a faixa do painel que a situação da mensalidade mudou. */
export const BILLING_EVENT = 'dwl:billing-changed';

/** "2027-01-10" -> "10/01/2027" (sem passar por Date: o fuso trocaria o dia) */
export const showDate = (iso: string) => iso.split('-').reverse().join('/');

const PAID_WITH = { pix: 'Pix', boleto: 'boleto', credit_card: 'cartão', manual: 'fora do sistema' } as const;

export function invoiceStatus(i: Invoice, today: string): { label: string; tone: 'zinc' | 'amber' | 'emerald' | 'red'; detail?: string } {
  if (i.status === 'cancelled') return { label: 'Cancelada', tone: 'zinc' };
  if (i.status === 'paid') {
    if (i.chargeStatus === 'refunded') return { label: 'Estornada', tone: 'zinc' };
    return { label: 'Paga', tone: 'emerald', detail: `${i.paidAt ? new Date(i.paidAt).toLocaleDateString('pt-BR') : ''}${i.paidWith ? ` · ${PAID_WITH[i.paidWith]}` : ''}` };
  }
  const waiting = i.chargeMethod === 'boleto' && i.chargeStatus === 'pending' ? 'Boleto gerado' : i.chargeStatus === 'processing' ? 'Pagamento em confirmação' : undefined;
  if (i.dueDate < today) return { label: 'Atrasada', tone: 'red', detail: waiting };
  return { label: i.dueDate === today ? 'Vence hoje' : 'Em aberto', tone: 'amber', detail: waiting };
}
