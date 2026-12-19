import { brl } from '../common/money';
import type { StoreMenu } from './robot-order';

/**
 * Monta o atendente virtual sem a loja escrever instruções: o que já está cadastrado é lido na hora
 * (nunca copiado, para não ficar velho) e o resto são perguntas de toque, que viram frases aqui.
 */
export type Answers = Record<string, { v: string; d?: string }>;

interface Option {
  value: string;
  label: string;
  /** o que o robô lê; recebe o detalhe que a loja escreveu, se houver */
  say: (detail: string) => string;
  /** abre um campo curto quando esta opção é escolhida */
  detail?: string;
  placeholder?: string;
}
interface Question {
  key: string;
  about: 'store' | 'style';
  label: string;
  /** opção já marcada; só para o jeito de atender. Fato da loja nunca é suposto. */
  initial?: string;
  when?: (menu: StoreMenu) => boolean;
  options: Option[];
}

const no = (say: string, label = 'Não'): Option => ({ value: 'nao', label, say: () => say });

const QUESTIONS: Question[] = [
  {
    key: 'vale',
    about: 'store',
    label: 'Aceita vale-refeição ou vale-alimentação?',
    options: [
      { value: 'sim', label: 'Sim', detail: 'Quais?', placeholder: 'Ex.: Alelo e Sodexo', say: (d) => `Vale-refeição ou alimentação: aceita${d ? ` (${d})` : ', mas a bandeira quem confirma é a equipe'}. Pedido pago com vale quem fecha é a equipe: junte os dados e marque equipe "assumir".` },
      no('Vale-refeição ou alimentação: não aceita.'),
    ],
  },
  {
    key: 'maquininha',
    about: 'store',
    label: 'O entregador leva a maquininha de cartão?',
    when: (m) => m.store.acceptsDelivery,
    options: [
      { value: 'sim', label: 'Sim', say: () => 'Cartão na entrega: o entregador leva a maquininha.' },
      no('Cartão na entrega: NÃO aceita, o entregador não leva maquininha. Para entrega, só Pix ou dinheiro; nunca monte pedido de entrega no cartão.'),
    ],
  },
  {
    key: 'parcela',
    about: 'store',
    label: 'Parcela no cartão?',
    options: [{ value: 'sim', label: 'Sim', detail: 'Em até quantas vezes?', placeholder: 'Ex.: 2x acima de R$ 100', say: (d) => `Parcelamento no cartão: sim${d ? `, ${d}` : '; a equipe diz em quantas vezes'}.` }, no('Parcelamento no cartão: não faz.')],
  },
  {
    key: 'troca',
    about: 'store',
    label: 'Dá para trocar um ingrediente por outro?',
    options: [{ value: 'sim', label: 'Sim', say: () => 'Trocar um ingrediente por outro: pode, sem mudar o preço. Vai em observacao do item.' }, no('Trocar um ingrediente por outro: não faz. Só dá para tirar.', 'Só tirar')],
  },
  {
    key: 'talher',
    about: 'store',
    label: 'Manda talher e guardanapo?',
    options: [
      { value: 'sempre', label: 'Sempre', say: () => 'Talheres e guardanapo: vão em todo pedido.' },
      { value: 'pedir', label: 'Só se pedir', say: () => 'Talheres e guardanapo: só quando o cliente pede; aí vai em observacao do item.' },
      no('Talheres e guardanapo: não manda.'),
    ],
  },
  {
    key: 'estacionamento',
    about: 'store',
    label: 'Tem estacionamento?',
    when: (m) => m.store.acceptsDineIn || m.store.acceptsPickup,
    options: [{ value: 'sim', label: 'Sim', say: () => 'Estacionamento: tem.' }, no('Estacionamento: não tem.')],
  },
  {
    key: 'encomenda',
    about: 'store',
    label: 'Aceita encomenda para festa?',
    options: [
      { value: 'sim', label: 'Sim', detail: 'Com quanto tempo antes?', placeholder: 'Ex.: 2 dias antes', say: (d) => `Encomenda para festa: aceita${d ? `, pedindo ${d}` : ''}. O valor quem passa é a equipe: pergunte a data e a quantidade e marque equipe "assumir".` },
      no('Encomenda para festa: não faz.'),
    ],
  },
  {
    key: 'referencia',
    about: 'store',
    label: 'Tem um ponto de referência perto da loja?',
    options: [{ value: 'sim', label: 'Sim', detail: 'Qual?', placeholder: 'Ex.: em frente à praça', say: (d) => (d ? `Ponto de referência da loja: ${d}.` : '') }, no('')],
  },
  {
    key: 'tom',
    about: 'style',
    label: 'Como ele fala?',
    initial: 'simpatico',
    options: [
      { value: 'simpatico', label: 'Simpático', say: () => 'Fale de um jeito simpático, leve e educado, como um bom atendente de balcão.' },
      { value: 'animado', label: 'Animado', say: () => 'Fale de um jeito alegre e animado, próximo do cliente, sem exagerar.' },
      { value: 'formal', label: 'Mais sério', say: () => 'Fale de um jeito sério e respeitoso: trate por senhor ou senhora e não use gírias.' },
    ],
  },
  {
    key: 'emoji',
    about: 'style',
    label: 'Usa emoji?',
    initial: 'pouco',
    options: [
      { value: 'pouco', label: 'Pouco', say: () => 'Use no máximo 1 emoji por mensagem, e nenhum com cliente chateado.' },
      { value: 'nao', label: 'Não', say: () => 'Não use emoji.' },
    ],
  },
  {
    key: 'oferta',
    about: 'style',
    label: 'Oferece bebida ou acompanhamento?',
    initial: 'sim',
    options: [
      { value: 'sim', label: 'Sim, uma vez', say: () => 'Se o cliente pediu só o prato e ainda falta outra informação do pedido, aproveite a mesma mensagem para oferecer uma bebida ou acompanhamento do cardápio. Uma vez só por conversa, sem insistir.' },
      { value: 'nao', label: 'Não', say: () => 'Não ofereça produtos que o cliente não pediu.' },
    ],
  },
];

const picked = (q: Question, answers: Answers) => {
  const a = answers[q.key];
  const option = q.options.find((o) => o.value === (a?.v ?? q.initial));
  return option ? { option, detail: (option.detail && a?.d) || '' } : null;
};

/** Só perguntas e opções que existem. */
export function cleanAnswers(raw: unknown): Answers {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, { v?: unknown; d?: unknown } | null>;
  const out: Answers = {};
  for (const q of QUESTIONS) {
    const a = Object.hasOwn(from, q.key) ? from[q.key] : null;
    const option = q.options.find((o) => o.value === a?.v);
    if (!option) continue;
    const d = option.detail && typeof a?.d === 'string' ? a.d.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    out[q.key] = { v: option.value, ...(d ? { d } : {}) };
  }
  return out;
}

/** As respostas em frases para a I.A. */
export function answersText(raw: unknown, menu: StoreMenu) {
  const answers = cleanAnswers(raw);
  const of = (about: Question['about']) =>
    QUESTIONS.filter((q) => q.about === about && (!q.when || q.when(menu)))
      .map((q) => picked(q, answers))
      .map((p) => p?.option.say(p.detail.replace(/[.\s]+$/, '')))
      .filter(Boolean)
      .map((s) => `- ${s}`)
      .join('\n');
  return { store: of('store'), style: of('style') };
}

/** Os mais vendidos que ainda dá para pedir. */
export function bestSellers(menu: StoreMenu, max = 5) {
  const products = new Map(menu.categories.flatMap((c) => c.products).map((p) => [p.id, p]));
  return menu.popular
    .flatMap((id) => products.get(id) ?? [])
    .filter((p) => p.isAvailable)
    .slice(0, max)
    .map((p) => p.name);
}

const DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "seg a sex 18:00 às 23:00; dom 17:00 às 22:00" */
function hoursText(hours: StoreMenu['store']['openingHours']) {
  const byDay = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ d, t: hours.filter((h) => h.weekday === d).map((h) => `${h.opensAt} às ${h.closesAt}`).join(' e ') }));
  const runs: { from: number; to: number; t: string }[] = [];
  for (const { d, t } of byDay) {
    const last = runs.at(-1);
    if (last?.t === t) last.to = d;
    else runs.push({ from: d, to: d, t });
  }
  return runs
    .filter((r) => r.t)
    .map((r) => `${r.from === 1 && r.to === 0 ? 'todos os dias' : r.from === r.to ? DAYS[r.from] : `${DAYS[r.from]} a ${DAYS[r.to]}`} ${r.t}`)
    .join('; ');
}

/** O que a loja vê na tela: o que o robô já sabe e o que falta cadastrar. */
export function robotProfile(menu: StoreMenu, raw: unknown) {
  const { store: s, categories, neighborhoods, coupons, loyalty, points } = menu;
  const products = categories.flatMap((c) => c.products);
  const best = bestSellers(menu, 3);
  const bare = products.filter((p) => !p.description?.trim()).length;
  const hours = hoursText(s.openingHours);
  const fees = neighborhoods.map((n) => n.feeCents);
  const fee = fees.length ? (Math.min(...fees) === Math.max(...fees) ? `taxa de ${brl(fees[0])}` : `taxas de ${brl(Math.min(...fees))} a ${brl(Math.max(...fees))}`) : '';
  const types = [s.acceptsDelivery && 'entrega', s.acceptsPickup && 'retirada'].filter(Boolean).join(' e ');
  const times = [s.acceptsDelivery && `entrega em ${s.deliveryTimeMin} a ${s.deliveryTimeMax} min`, s.acceptsPickup && `retirada em ${s.pickupTimeMin} a ${s.pickupTimeMax} min`].filter(Boolean).join(', ');
  const knows = [
    ...(products.length ? [{ label: 'Cardápio', text: `${count(products.length, 'item', 'itens')} em ${count(categories.length, 'categoria', 'categorias')}, com preços, adicionais e o que está em falta` }] : []),
    ...(best.length ? [{ label: 'Mais pedidos', text: best.join(', ') }] : []),
    ...(hours ? [{ label: 'Horários', text: hours }] : []),
    { label: 'Endereço', text: `${s.street}, ${s.number}, ${s.neighborhood}, ${s.city}` },
    ...(types ? [{ label: 'Atende', text: `${types}${times ? ` (${times})` : ''}` }] : []),
    ...(s.acceptsDelivery && neighborhoods.length ? [{ label: 'Bairros', text: `${count(neighborhoods.length, 'bairro', 'bairros')}, ${fee}` }] : []),
    ...(s.minOrderCents ? [{ label: 'Pedido mínimo', text: brl(s.minOrderCents) }] : []),
    { label: 'Pagamento', text: 'Pix, dinheiro e cartão' },
    ...(coupons.length ? [{ label: 'Cupons', text: coupons.map((c) => c.code).join(', ') }] : []),
    ...(points ? [{ label: 'Pontos', text: `a cada R$ 1, ${count(points.pointsPerReal, 'ponto', 'pontos')}${points.rewards.length ? `; troca a partir de ${points.rewards[0].points} pontos` : ''}` }] : []),
    ...(loyalty ? [{ label: 'Fidelidade', text: `a cada ${loyalty.ordersRequired} pedidos, ${brl(loyalty.rewardCents)} de desconto` }] : []),
  ];
  const missing = [
    ...(products.length ? [] : ['O cardápio está vazio: sem ele o robô não vende. Cadastre em Cardápio.']),
    ...(hours ? [] : ['Os horários não estão cadastrados. Arrume em Lojas.']),
    ...(s.acceptsDelivery && !neighborhoods.length ? ['Nenhum bairro de entrega cadastrado: ele vai dizer que não entrega. Arrume em Lojas.'] : []),
    ...(bare ? [`${bare === 1 ? '1 item está' : `${bare} itens estão`} sem descrição: ele não sabe dizer o que vem. Complete em Cardápio.`] : []),
  ];
  const answers = cleanAnswers(raw);
  for (const q of QUESTIONS) if (q.initial) answers[q.key] ??= { v: q.initial };
  const questions = QUESTIONS.filter((q) => !q.when || q.when(menu)).map(({ key, about, label, options }) => ({
    key,
    about,
    label,
    options: options.map((o) => ({ value: o.value, label: o.label, detail: o.detail ?? null, placeholder: o.placeholder ?? null })),
  }));
  return { knows, missing, questions, answers };
}
