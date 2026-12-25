import { HttpException } from '@nestjs/common';
import type { CatalogService, PlacedOrder } from '../catalog/catalog.service';
import { voucherBrand } from '../common/voucher';
import { normalizePhone, phoneVariants } from '../common/phone';

/**
 * Pedido montado pela I.A. Ela só diz o que o cliente escolheu, por códigos do cardápio; preço, regras,
 * resumo e gravação são daqui. O pedido só é gravado depois que o cliente confirma exatamente o resumo que recebeu.
 */
export type StoreMenu = Awaited<ReturnType<CatalogService['getStoreMenu']>>;
type OrderInput = Parameters<CatalogService['simulateOrder']>[2];
type Simulation = Awaited<ReturnType<CatalogService['simulateOrder']>>;

export interface AiOrder {
  tipo: 'entrega' | 'retirada';
  nome: string;
  telefone: string | null;
  rua: string | null;
  numero: string | null;
  complemento: string | null;
  referencia: string | null;
  bairro: string | null;
  pagamento: 'pix' | 'dinheiro' | 'credito' | 'debito' | 'vale';
  bandeira_vale: string | null;
  troco_para: number | null;
  cupom: string | null;
  observacao: string | null;
  itens: {
    produto: string | null;
    tamanho: string | null;
    sabores: string[];
    quantidade: number;
    adicionais: { codigo: string; quantidade: number }[];
    observacao: string | null;
  }[];
}

const text = (description: string) => ({ type: ['string', 'null'], description });
const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
export const ORDER_SCHEMA = {
  anyOf: [
    { type: 'null' },
    object({
      tipo: { type: 'string', enum: ['entrega', 'retirada'] },
      nome: { type: 'string' },
      telefone: text('com DDD; null quando o WhatsApp já mostrou o número'),
      rua: text('só na entrega'),
      numero: text('"s/n" se não tiver'),
      complemento: text('apartamento, bloco'),
      referencia: text('ponto de referência'),
      bairro: text('nome e código do bairro, ex.: Nome [b99]'),
      pagamento: { type: 'string', enum: ['pix', 'dinheiro', 'credito', 'debito', 'vale'], description: 'vale = vale-refeição ou vale-alimentação' },
      bandeira_vale: text('só no vale: a bandeira que o cliente disse, ex.: Alelo'),
      troco_para: { type: ['number', 'null'], description: 'em reais; null sem troco' },
      cupom: text('código do cupom que o cliente pediu para usar'),
      observacao: text('recado para o pedido inteiro'),
      itens: {
        type: 'array',
        items: object({
          produto: text('nome e código do produto, ex.: Nome [p99]; null em item montado por tamanho e sabor'),
          tamanho: text('nome e código do tamanho, ex.: Nome [t99], só em item por tamanho'),
          sabores: { type: 'array', items: { type: 'string' }, description: 'nome e código de cada sabor, ex.: Nome [p99]' },
          quantidade: { type: 'integer', description: 'unidades; em produto por peso, porções de 100 g' },
          adicionais: { type: 'array', items: object({ codigo: { type: 'string', description: 'nome e código, ex.: Nome [o99]' }, quantidade: { type: 'integer' } }) },
          observacao: text('recado do item, ex.: sem cebola'),
        }),
      },
    }),
  ],
};

/** O que deu para entender da conversa, para a equipe conferir: tudo pode faltar. */
const orderObject = ORDER_SCHEMA.anyOf[1] as { properties: Record<string, unknown> };
export const DRAFT_SCHEMA = object({
  ...orderObject.properties,
  tipo: { type: ['string', 'null'], enum: ['entrega', 'retirada', null] },
  nome: text('como o cliente se chama, só se ele disse'),
  telefone: text('com DDD, só se ele escreveu'),
  pagamento: { type: ['string', 'null'], enum: ['pix', 'dinheiro', 'credito', 'debito', 'vale', null] },
  duvidas: { type: 'array', items: { type: 'string' }, description: 'o que o cliente pediu e não ficou claro ou não existe no cardápio, em frases curtas' },
});
export type AiDraft = Omit<AiOrder, 'tipo' | 'nome' | 'pagamento'> & { tipo: AiOrder['tipo'] | null; nome: string | null; pagamento: AiOrder['pagamento'] | null; duvidas: string[] };

/** Códigos curtos no lugar dos ids: a I.A. não erra e o texto fica barato. Mesma ordem do cardápio, para o cache valer. */
export function menuCodes(menu: StoreMenu) {
  const byId = new Map<string, string>();
  const byCode = new Map<string, { id: string; name: string }>();
  const sizeCategory = new Map<string, string>();
  const add = (letter: string, { id, name }: { id: string; name: string }) => {
    if (byId.has(id)) return;
    const code = `${letter}${[...byCode.keys()].filter((c) => c[0] === letter).length + 1}`;
    byId.set(id, code);
    byCode.set(code, { id, name });
  };
  for (const c of menu.categories) {
    if ('sizes' in c)
      for (const s of c.sizes ?? []) {
        add('t', s);
        sizeCategory.set(s.id, c.id);
      }
    for (const p of c.products) add('p', p);
  }
  for (const g of menu.optionGroups) for (const o of g.options) add('o', o);
  for (const n of menu.neighborhoods) add('b', n);
  return { tag: (id: string) => `[${byId.get(id)}]`, get: (code: string) => byCode.get(code), sizeCategory };
}
export type MenuCodes = ReturnType<typeof menuCodes>;

/** O que falta ou não vale no pedido, em palavras que a I.A. usa para falar com o cliente. */
export class OrderProblem extends Error {}

export function problemOf(e: unknown): string {
  if (e instanceof OrderProblem) return e.message;
  if (e instanceof HttpException && e.getStatus() < 500) {
    const body = e.getResponse() as { message?: string | string[] };
    return [body.message ?? e.message].flat().join('; ');
  }
  throw e;
}

/** vem "Inteiro [o2]": o nome confere o código, para a I.A. não trocar uma escolha por outra */
function idOf(codes: MenuCodes, code: string | null, letter: string, what: string) {
  const m = /^(.*)\[\s*([ptob]\d+)\s*\]\s*$/i.exec(code ?? '');
  const hit = m && m[2].toLowerCase().startsWith(letter) ? codes.get(m[2].toLowerCase()) : undefined;
  if (!hit) throw new OrderProblem(`${what} não encontrado no cardápio: ${code ?? 'vazio'}`);
  if (plain(m![1]) !== plain(hit.name)) throw new OrderProblem(`O código ${m![2]} é de "${hit.name}", não de "${m![1].trim()}"`);
  return hit.id;
}

/** Rascunho para a tela de pedido novo: o que não deu para casar com o cardápio vira aviso, não erro. */
export function toDraft(d: AiDraft, codes: MenuCodes, chatPhone: string | null) {
  const warnings = d.duvidas.map((x) => x.trim().slice(0, 160)).filter(Boolean);
  const noCode = (s: string | null) => (s ?? '').replace(/\s*\[[^\]]*\]/g, '').trim();
  const find = (code: string | null, letter: string, what: string) => {
    try {
      return idOf(codes, code, letter, what);
    } catch {
      warnings.push(`${what} não encontrado no cardápio: ${noCode(code) || 'sem nome'}`);
      return null;
    }
  };
  const count = (n: number, max: number) => (Number.isInteger(n) && n >= 1 && n <= max ? n : 1);
  type Line = { quantity: number; notes: string; options: { optionId: string; quantity: number }[]; productId?: string; pizza?: { categoryId: string; sizeId: string; flavorIds: string[] } };
  const items = d.itens.slice(0, 50).flatMap((i): Line[] => {
    const options = i.adicionais.flatMap((a) => {
      const optionId = find(a.codigo, 'o', 'Adicional');
      return optionId ? [{ optionId, quantity: count(a.quantidade, 99) }] : [];
    });
    const common = { quantity: count(i.quantidade, 500), notes: cut(i.observacao, 200) ?? '', options };
    if (!i.tamanho) {
      const productId = find(i.produto, 'p', 'Produto');
      return productId ? [{ ...common, productId }] : [];
    }
    const sizeId = find(i.tamanho, 't', 'Tamanho');
    const flavorIds = (i.sabores.length ? i.sabores : i.produto ? [i.produto] : []).slice(0, 4).flatMap((f) => find(f, 'p', 'Sabor') ?? []);
    return sizeId && flavorIds.length ? [{ ...common, pizza: { categoryId: codes.sizeCategory.get(sizeId)!, sizeId, flavorIds } }] : [];
  });
  const phone = normalizePhone(chatPhone) ?? normalizePhone(d.telefone);
  return {
    type: d.tipo === 'entrega' ? ('delivery' as const) : d.tipo === 'retirada' ? ('pickup' as const) : null,
    name: cut(d.nome, 80) ?? null,
    phone: phone ? phoneVariants(phone).sort((a, b) => b.length - a.length)[0].slice(2) : null,
    address:
      d.tipo !== 'retirada' && (d.rua || d.bairro)
        ? {
            street: cut(d.rua, 120) ?? '',
            number: cut(d.numero, 20) ?? '',
            complement: cut(d.complemento, 80) ?? '',
            reference: cut(d.referencia, 120) ?? '',
            neighborhoodId: d.bairro ? find(d.bairro, 'b', 'Bairro') : null,
          }
        : null,
    paymentMethod: d.pagamento ? PAY[d.pagamento] : null,
    changeForCents: d.pagamento === 'dinheiro' && d.troco_para && d.troco_para > 0 ? Math.round(d.troco_para * 100) : null,
    // a tela de pedido novo não tem campo de bandeira: vai na observação, que sai na comanda
    notes: cut([d.pagamento === 'vale' && d.bandeira_vale ? `Vale: ${d.bandeira_vale.trim()}` : '', d.observacao?.trim()].filter(Boolean).join('. '), 300) ?? null,
    items,
    warnings: [...new Set(warnings)].slice(0, 8),
  };
}

const PAY = { pix: 'pix', dinheiro: 'cash', credito: 'credit_card', debito: 'debit_card', vale: 'voucher' } as const;
const cut = (s: string | null, max: number) => s?.trim().slice(0, max) || undefined;

export function toOrder(o: AiOrder, codes: MenuCodes, chatPhone: string | null): OrderInput {
  const need = (code: string | null, letter: string, what: string) => idOf(codes, code, letter, what);
  const name = cut(o.nome, 80);
  if (!name || name.length < 2) throw new OrderProblem('Falta o nome do cliente');
  const phone = normalizePhone(chatPhone) ?? normalizePhone(o.telefone);
  if (!phone) throw new OrderProblem('Falta o telefone do cliente com DDD');
  if (!o.itens.length) throw new OrderProblem('O pedido está sem itens');
  if (o.itens.length > 50) throw new OrderProblem('O pedido tem itens demais');
  let address: OrderInput['address'];
  if (o.tipo === 'entrega') {
    const street = cut(o.rua, 120);
    const number = cut(o.numero, 20);
    if (!street || street.length < 2) throw new OrderProblem('Falta a rua da entrega');
    if (!number) throw new OrderProblem('Falta o número da casa ou prédio');
    address = { street, number, complement: cut(o.complemento, 80), reference: cut(o.referencia, 120), neighborhoodId: need(o.bairro, 'b', 'Bairro') };
  }
  return {
    type: o.tipo === 'entrega' ? 'delivery' : 'pickup',
    // o mesmo formato do catálogo: DDD + número com o 9, para ser o mesmo cadastro
    customer: { name, phone: phoneVariants(phone).sort((a, b) => b.length - a.length)[0].slice(2) },
    address,
    paymentMethod: PAY[o.pagamento],
    paymentBrand: o.pagamento === 'vale' ? voucherBrand(o.bandeira_vale) : undefined,
    changeForCents: o.pagamento === 'dinheiro' && o.troco_para ? Math.round(o.troco_para * 100) : undefined,
    couponCode: cut(o.cupom, 40),
    notes: cut(o.observacao, 300),
    items: o.itens.map((i) => {
      if (!Number.isInteger(i.quantidade) || i.quantidade < 1 || i.quantidade > 500) throw new OrderProblem('Quantidade inválida em um item');
      const options = i.adicionais.map((a) => {
        if (!Number.isInteger(a.quantidade) || a.quantidade < 1 || a.quantidade > 99) throw new OrderProblem('Quantidade inválida em um adicional');
        return { optionId: need(a.codigo, 'o', 'Adicional'), quantity: a.quantidade };
      });
      const common = { quantity: i.quantidade, notes: cut(i.observacao, 200), options };
      if (!i.tamanho) return { ...common, productId: need(i.produto, 'p', 'Produto') };
      const sizeId = need(i.tamanho, 't', 'Tamanho');
      const flavors = i.sabores.length ? i.sabores : i.produto ? [i.produto] : [];
      if (!flavors.length || flavors.length > 4) throw new OrderProblem('Falta escolher o sabor');
      return { ...common, pizza: { categoryId: codes.sizeCategory.get(sizeId)!, sizeId, flavorIds: flavors.map((f) => need(f, 'p', 'Sabor')) } };
    }),
  };
}

const brl = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`;
const PAY_LABEL = { pix: 'Pix', cash: 'dinheiro', credit_card: 'cartão de crédito', debit_card: 'cartão de débito', voucher: 'vale-refeição' };

/** O resumo que o cliente confirma. Quem escreve é o sistema, com os valores que serão gravados. */
export function summary(order: OrderInput, sim: Simulation, menu: StoreMenu, showPhone: boolean) {
  const a = order.address;
  const district = a && menu.neighborhoods.find((n) => n.id === a.neighborhoodId)?.name;
  const pay = PAY_LABEL[order.paymentMethod!] + (order.paymentBrand ? ` (${order.paymentBrand})` : '') + (order.changeForCents ? `, troco para ${brl(order.changeForCents)}` : order.paymentMethod === 'cash' ? ', sem troco' : '');
  return [
    'Confira seu pedido:',
    '',
    ...sim.items.flatMap((i, n) => [
      `${i.soldByWeight ? `${Math.round(i.quantity * 100)} g de` : `${i.quantity}x`} ${i.name}: ${brl(i.totalCents)}`,
      ...i.options.map((o) => `   ${o.quantity > 1 ? `${o.quantity}x ` : ''}${o.name}`),
      ...(order.items[n]?.notes ? [`   Obs.: ${order.items[n].notes}`] : []),
    ]),
    '',
    ...(sim.deliveryFeeCents ? [`Entrega: ${brl(sim.deliveryFeeCents)}`] : []),
    ...(sim.discountCents ? [`Desconto${order.couponCode ? ` (${order.couponCode})` : ''}: -${brl(sim.discountCents)}`] : []),
    `Total: ${brl(sim.totalCents)}`,
    '',
    a ? `Entregar em: ${[`${a.street}, ${a.number}`, a.complement, district, a.reference].filter(Boolean).join(', ')}` : 'Retirada na loja',
    `Nome: ${order.customer.name}`,
    ...(showPhone ? [`Telefone: ${order.customer.phone}`] : []),
    `Pagamento: ${pay}`,
    ...(order.notes ? [`Obs.: ${order.notes}`] : []),
    '',
    a ? 'O endereço de entrega está certo? Posso confirmar?' : 'Posso confirmar?',
  ].join('\n');
}

export const placedText = (order: PlacedOrder, minutes: number | null, pay: OrderInput['paymentMethod'], type: OrderInput['type']) =>
  [
    `Pedido #${order.number} enviado para a loja! Total: ${brl(order.totalCents)}.`,
    ...(minutes ? [`Previsão: cerca de ${minutes} min para ${type === 'delivery' ? 'chegar' : 'retirar'}.`] : []),
    ...(pay === 'pix' ? ['Alguém da equipe continua por aqui para combinar o Pix.'] : ['Qualquer coisa, é só chamar por aqui.']),
  ].join('\n');

// ---------------------------------------------------------------- resumos esperando o "pode confirmar"

/** o WhatsApp muda marcas e espaços, e corta texto longo com "Ler mais" */
const plain = (s: string) =>
  s
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/(lermais|readmore)$/, '');

/** os mesmos itens, escolhas e tipo? (nome, observação e endereço podem vir escritos de outro jeito) */
export const sameItems = (a: OrderInput, b: OrderInput) => {
  const key = (o: OrderInput) =>
    JSON.stringify([
      o.type,
      o.paymentMethod,
      o.paymentBrand,
      o.items
        .map((i) => JSON.stringify([i.productId, i.pizza?.sizeId, [...(i.pizza?.flavorIds ?? [])].sort(), i.quantity, i.options.map((x) => `${x.optionId}x${x.quantity}`).sort()]))
        .sort(),
    ]);
  return key(a) === key(b);
};

export interface Pending {
  order: OrderInput;
  totalCents: number;
  minutes: number | null;
  /** gravação em andamento ou feita: confirmar de novo devolve o mesmo pedido */
  placing?: Promise<PlacedOrder>;
  number?: number;
}

const TTL_MS = 3 * 3_600_000;
/** Atalho na memória. Se a API reiniciou, vale o resumo que está escrito na conversa (sameSummary). */
export class PendingOrders {
  private readonly list: { chat: string; text: string; lines: string[]; at: number; pending: Pending }[] = [];

  add(chat: string, text: string, pending: Pending): Pending {
    const now = Date.now();
    const keep = this.list.filter((x) => now - x.at < TTL_MS && !(x.chat === chat && x.text === plain(text) && !x.pending.placing));
    this.list.splice(0, this.list.length, ...keep.slice(-2000), { chat, text: plain(text), lines: text.split('\n').map(plain).filter(Boolean), at: now, pending });
    return pending;
  }

  /** O resumo mais novo da conversa, se for um dos que saíram daqui. */
  find(chat: string, ownLines: string[], told = toldNumbers(ownLines)): Pending | null {
    /** Todas as linhas do resumo estão na mensagem lida: o que o WhatsApp acrescentar (link, telefone) não atrapalha. */
    const inside = (all: string[], line: string) => {
      const read = new Set(line.split('\n').map(plain));
      return all.every((l) => read.has(l));
    };
    const mine = this.list.filter((x) => x.chat === chat && Date.now() - x.at < TTL_MS && !(x.pending.number && told.includes(x.pending.number))).reverse();
    for (const line of [...ownLines].reverse()) {
      const seen = plain(line);
      // já lançado depois do último resumo: o próximo "sim" é de outra coisa
      if (PLACED.test(line)) return null;
      const hit = mine.find((x) => x.text === seen || (seen.length >= 200 && x.text.startsWith(seen)) || inside(x.lines, line));
      if (hit) return hit.pending;
    }
    return null;
  }
}

const isSummary = (text: string) => text.startsWith('Confira seu pedido');
/** pedidos que o cliente já sabe que foram lançados: pedir outro igual é um pedido novo */
export const toldNumbers = (ownLines: string[]) => ownLines.flatMap((l) => Number(PLACED.exec(l)?.[1]) || []);
export const HANDOFF = 'Vou chamar alguém da equipe para fechar seu pedido por aqui.';

/** O resumo mais novo que o cliente viu e ainda não virou pedido. */
export function shownSummary(ownLines: string[]): string | null {
  for (const line of [...ownLines].reverse()) {
    if (PLACED.test(line)) return null;
    if (isSummary(line)) return line;
  }
  return null;
}

/** Resumos mandados desde o último desfecho (pedido lançado ou equipe chamada). */
export const summariesInARow = (ownLines: string[]) =>
  ownLines.reduce((n, l) => (PLACED.test(l) || l.startsWith(HANDOFF) ? 0 : n + (isSummary(l) ? 1 : 0)), 0);

/** O cliente viu exatamente este pedido? Linha por linha, nos dois sentidos; telefone solto é o WhatsApp repetindo. */
export function sameSummary(shown: string, now: string) {
  const lines = (t: string) => t.split('\n').map(plain).filter(Boolean);
  const a = new Set(lines(shown).filter((l) => !/^\d{10,13}$/.test(l)));
  const b = new Set(lines(now));
  return a.size === b.size && [...b].every((l) => a.has(l));
}

/** mensagem do sistema que avisa o pedido lançado */
export const PLACED = /Pedido #(\d+) enviado para a loja/;
