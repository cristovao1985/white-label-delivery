import { PLATFORM_NAME } from './platform';

/**
 * Kit de vendas do super admin: dados da proposta, preços e a conta de economia.
 * Fica salvo só neste navegador (localStorage); nada disso vai para o banco.
 */
export interface SalesConfig {
  // proposta
  prospect: string; // empresa que vai receber
  prospectContact: string; // nome de quem vai receber
  prospectWhatsapp: string; // para abrir a conversa com a mensagem pronta
  city: string;
  // investimento (texto livre em reais; vazio = "sob consulta")
  monthly: string;
  setup: string;
  trialDays: string;
  validityDays: string;
  includes: string; // um item por linha
  // conta de economia (exemplo para o cliente)
  ordersPerMonth: string;
  avgTicket: string;
  commissionPct: string; // comissão do app de delivery
  migratePct: string; // parte dos pedidos que passa para o canal próprio
  // vendedor
  sellerName: string;
  sellerWhatsapp: string;
  sellerEmail: string;
  sellerInstagram: string;
}

export const DEFAULT_SALES: SalesConfig = {
  prospect: '',
  prospectContact: '',
  prospectWhatsapp: '',
  city: '',
  monthly: '',
  setup: '',
  trialDays: '15',
  validityDays: '15',
  includes: [
    'Catálogo online com a sua marca e link próprio',
    'Quadro de pedidos, comanda e aviso de pedido novo',
    'Entregadores, rotas e acerto',
    'Cupons, artes para redes sociais e relatórios',
    'Apps para a loja e para o cliente (sem baixar da loja)',
    'Ajuda para montar o cardápio e suporte pelo WhatsApp',
  ].join('\n'),
  ordersPerMonth: '600',
  avgTicket: '55',
  commissionPct: '20',
  migratePct: '30',
  sellerName: '',
  sellerWhatsapp: '',
  sellerEmail: '',
  sellerInstagram: '',
};

const KEY = 'oxe.sales.config';

export const salesStore = {
  load(): SalesConfig {
    if (typeof window === 'undefined') return DEFAULT_SALES;
    try {
      return { ...DEFAULT_SALES, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    } catch {
      return DEFAULT_SALES;
    }
  },
  save(c: SalesConfig) {
    localStorage.setItem(KEY, JSON.stringify(c));
  },
};

/** "1.234,56" ou "1234.56" → número (0 se vazio/ inválido) */
export const num = (v: string) => {
  const s = v.trim().replace(/[^\d.,-]/g, '');
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(n) ? n : 0;
};

export const brl = (n: number, cents = false) =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });

/** Preço digitado formatado, ou "sob consulta". */
export const price = (v: string) => (num(v) > 0 ? brl(num(v), num(v) % 1 !== 0) : 'Sob consulta');

/**
 * Conta de economia (ilustrativa, com os números da proposta):
 * quanto a loja paga de comissão nos pedidos que passam para o canal próprio, menos a mensalidade.
 */
export function savings(c: SalesConfig) {
  const orders = num(c.ordersPerMonth);
  const ticket = num(c.avgTicket);
  const pct = num(c.commissionPct) / 100;
  const migrate = Math.min(100, num(c.migratePct)) / 100;
  const monthly = num(c.monthly);
  const appRevenue = orders * ticket;
  const commissionAll = appRevenue * pct; // comissão paga hoje em todos os pedidos do app
  const migratedOrders = Math.round(orders * migrate);
  const commissionSaved = migratedOrders * ticket * pct; // deixa de pagar nos que vêm pelo canal próprio
  const net = commissionSaved - monthly;
  return {
    orders,
    ticket,
    pct: num(c.commissionPct),
    migrate: Math.round(migrate * 100),
    monthly,
    appRevenue,
    commissionAll,
    commissionYear: commissionAll * 12,
    migratedOrders,
    commissionSaved,
    net,
    netYear: net * 12,
    /** pedidos pelo canal próprio que pagam a mensalidade */
    breakEvenOrders: ticket * pct > 0 ? Math.ceil(monthly / (ticket * pct)) : 0,
  };
}

export const whatsappDigits = (phone: string) => {
  const d = phone.replace(/\D/g, '');
  if (d.length < 10) return null;
  return d.length <= 11 ? `55${d}` : d;
};

/** Mensagem de abordagem para o WhatsApp do cliente (o PDF vai junto, anexado). */
export function pitchMessage(c: SalesConfig) {
  const s = savings(c);
  const hi = c.prospectContact.trim() ? `Olá, ${c.prospectContact.trim().split(' ')[0]}! Tudo bem?` : 'Olá! Tudo bem?';
  const lines = [
    hi,
    c.sellerName.trim() && c.sellerName.toLowerCase().includes(PLATFORM_NAME.toLowerCase())
      ? `Aqui é ${c.sellerName.trim()}.`
      : `Aqui é ${c.sellerName.trim() || 'a equipe'} do *${PLATFORM_NAME}*.`,
    '',
    `Ajudamos ${c.prospect.trim() ? `a *${c.prospect.trim()}*` : 'deliveries'}${c.city.trim() ? ` de ${c.city.trim()}` : ''} a vender pelo próprio canal, com a sua marca e *sem comissão por pedido*:`,
    '• Cardápio online com seu logo e link próprio',
    '• Pedidos do site, WhatsApp, balcão e iFood num quadro só',
    '• Rota de entrega organizada para o motoboy',
    '• Cupons e artes prontas para o Instagram',
  ];
  if (s.orders > 0 && s.ticket > 0 && s.pct > 0) {
    lines.push('', `Exemplo: se ${s.migrate}% dos seus ${s.orders} pedidos/mês passarem para o seu canal, você deixa de pagar cerca de *${brl(s.commissionSaved)} por mês* em comissão.`);
  }
  if (num(c.trialDays) > 0) lines.push('', `Dá para testar *${num(c.trialDays)} dias grátis*.`);
  lines.push('', 'Te mandei a apresentação em PDF. Posso te mostrar funcionando em 10 minutos?');
  return lines.join('\n');
}
