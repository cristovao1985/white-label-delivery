import {
  BarChart3,
  BellRing,
  Motorbike,
  CalendarClock,
  CheckCircle2,
  FileUp,
  Gift,
  Globe,
  ImageIcon,
  LayoutDashboard,
  ListOrdered,
  MapPinned,
  MonitorPlay,
  NotebookPen,
  Plug,
  Printer,
  QrCode,
  Route,
  Search,
  Smartphone,
  Sparkles,
  Star,
  TabletSmartphone,
  TicketPercent,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';

/**
 * Conteúdo comercial da plataforma (módulos, passos e ilustrações), usado na landing "Para empresas"
 * e no material de vendas do super admin. Edite aqui e os dois mudam juntos.
 */

export const MODULES: { icon: LucideIcon; title: string; text: string; badge?: string }[] = [
  {
    icon: Globe,
    title: 'Catálogo online com a sua marca',
    text: 'Seu logo, sua capa e suas cores em suamarca.com.br ou num endereço pronto. Busca, categorias em botões e finalização em 3 passos que lembra o cliente pelo telefone.',
  },
  {
    icon: UtensilsCrossed,
    title: 'Cardápio completo',
    text: 'Complementos obrigatórios, tamanhos e sabores com meio a meio, preço promocional (também por tamanho) e selos como Promoção e Mais vendido.',
  },
  {
    icon: FileUp,
    title: 'Traga o cardápio que você já tem',
    text: 'Traga direto do iFood, da 99Food ou da Quero, ou importe do Cardápio Web, do Anota AI, do Sisfood ou de uma planilha do Excel: produtos, fotos, complementos e preços sem digitar de novo.',
    badge: 'Novo',
  },
  {
    icon: MonitorPlay,
    title: 'Monitor da cozinha',
    text: 'Os pedidos numa TV ou tablet na cozinha e no bar, com tempo de preparo e botão Pronto. Conecta com um código, sem login, e cada local vê só o que é dele.',
    badge: 'Novo',
  },
  {
    icon: TabletSmartphone,
    title: 'Totem de autoatendimento',
    text: 'Um tablet vira totem: o cliente monta o pedido sozinho, com fotos, recebe a senha e paga no caixa. O pedido cai direto no seu quadro.',
    badge: 'Novo',
  },
  {
    icon: LayoutDashboard,
    title: 'Quadro de pedidos ao vivo',
    text: 'Pedido, Fazendo, Entrega e Concluído, com comanda impressa e aviso de pedido novo em qualquer tela. Cozinha cheia? Pause a loja por 15, 30 ou 60 minutos e ela volta sozinha.',
  },
  {
    icon: Plug,
    title: 'iFood, 99Food e Quero',
    text: 'Os pedidos dos apps entram sozinhos, junto com os do site, WhatsApp, telefone e balcão. Cada etapa que você avança é avisada ao app, com aceite automático se quiser.',
    badge: 'Novo',
  },
  {
    icon: Gift,
    title: 'Pontos ou cartão de selos',
    text: 'O cliente junta pontos a cada compra e troca por desconto, produto ou entrega grátis. Você define as regras e os prêmios. Prefere simples? Use o cartão de selos.',
    badge: 'Novo',
  },
  {
    icon: TicketPercent,
    title: 'Cupons e "Peça também"',
    text: 'Cupom de percentual, valor fixo ou frete grátis, com pedido mínimo, validade e limite por cliente. Antes de fechar, a sacola sugere bebida e sobremesa.',
  },
  {
    icon: CalendarClock,
    title: 'Pedido agendado',
    text: 'Se a loja quiser, o cliente escolhe o dia e o horário (até 7 dias), mesmo com a loja fechada. Bom para encomendas e almoço do dia seguinte.',
    badge: 'Novo',
  },
  {
    icon: Star,
    title: 'Acompanhamento e avaliação',
    text: 'O cliente acompanha o pedido com aviso no celular a cada etapa e avalia depois da entrega. As avaliações são anônimas e só a loja vê.',
    badge: 'Novo',
  },
  {
    icon: ImageIcon,
    title: 'Artes e links por rede',
    text: 'Artes com a sua marca para Instagram, Facebook e WhatsApp, e um link para cada rede: o relatório mostra quanto vendeu o Instagram, o Facebook, o Google…',
    badge: 'Novo',
  },
  {
    icon: Route,
    title: 'Rota e entregador no mapa',
    text: 'Ordem mais curta das entregas e rota impressa para o motoboy. Durante a entrega, você vê no mapa onde ele está, atualizado a cada 2 minutos.',
    badge: 'Novo',
  },
  {
    icon: Motorbike,
    title: 'Entregadores e acerto',
    text: 'Quem levou cada pedido, taxa por entrega, diária ou 100% da taxa. Acerto no fim do dia ou do mês, sem planilha. O motoboy confere tudo no app dele.',
    badge: 'Novo',
  },
  {
    icon: NotebookPen,
    title: 'Clientes e fiado',
    text: 'Quem compra, quanto gastou e o que pediu. Venda fiado com limite por pessoa, receba aos poucos e veja o valor entrar no caixa do dia em que foi pago.',
    badge: 'Novo',
  },
  {
    icon: MapPinned,
    title: 'Várias lojas e equipe',
    text: 'Horários que viram a madrugada, bairros com taxa própria e loja pausada com um clique. Gerente, atendente e cozinha só veem as lojas em que trabalham.',
  },
  {
    icon: BarChart3,
    title: 'Relatórios e histórico',
    text: 'Quanto vendi, horários de pico, mais vendidos e o resultado de cada cupom. No histórico, ache qualquer pedido, corrija um lançamento e exporte para o Excel.',
  },
  {
    icon: Search,
    title: 'Vitrine no marketplace',
    text: 'Se quiser, sua loja aparece na busca da cidade: clientes acham você pelo nome ou pelo produto. Tudo funciona no celular, sem instalar nada.',
  },
];

/** Pontos da seção "o cliente volta" (fidelidade, peça também, agendado, aviso, avaliação). */
export const LOYALTY_POINTS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Gift, title: 'Pontos que viram prêmio', text: 'O cliente junta pontos pelo telefone e troca por desconto, produto ou entrega grátis. Um motivo a mais para pedir no seu link, não no aplicativo.' },
  { icon: Sparkles, title: 'Peça também', text: 'Bebida e sobremesa aparecem na sacola antes de fechar, e o ticket médio sobe sem esforço do atendente.' },
  { icon: CalendarClock, title: 'Pedido agendado', text: 'Encomenda para amanhã ou para o fim de semana, com dia e horário, mesmo com a loja fechada.' },
  { icon: BellRing, title: 'Aviso no celular', text: 'Pedido aceito, saiu para entrega, chegou: o cliente fica sabendo sem precisar ligar para a loja.' },
  { icon: Star, title: 'Avaliação depois da entrega', text: 'Uma nota de 1 a 5 e um comentário. É anônimo, só a loja vê, e a média aparece nos relatórios.' },
];

export const STEPS = [
  { title: 'Solicite acesso', text: 'Preencha o formulário. Não precisa de cartão nem de contrato para conversar.' },
  { title: 'Montamos com você', text: 'Criamos sua conta, configuramos sua marca e ajudamos a subir o cardápio.' },
  { title: 'Divulgue e venda', text: 'Compartilhe seu link no Instagram e no WhatsApp e acompanhe os pedidos ao vivo.' },
];


/** Prévia ilustrativa do quadro de pedidos (só visual). */
export function BoardPreview() {
  const cols = [
    { title: 'Pedido', tone: 'bg-amber-50 ring-amber-200', cards: [['#128', 'Pizza Grande · ½ Calabresa ½ Frango', 'iFood'], ['#129', '2× X-Bacon · Coca 2 L', 'Catálogo']] },
    { title: 'Fazendo', tone: 'bg-sky-50 ring-sky-200', cards: [['#126', 'Açaí 500 ml · Granola', 'WhatsApp']] },
    { title: 'Entrega', tone: 'bg-emerald-50 ring-emerald-200', cards: [['#124', 'Combo Família', 'Balcão']] },
  ];
  return (
    <div aria-hidden className="rounded-2xl bg-zinc-900 p-3 shadow-2xl ring-1 ring-zinc-800 sm:p-4">
      <div className="mb-3 flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
        <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
        <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
        <span className="ml-3 flex items-center gap-1.5 text-[11px] text-emerald-400">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Ao vivo
        </span>
        <span className="ml-auto rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300">Hoje: 42 pedidos · R$ 2.380</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {cols.map((c) => (
          <div key={c.title} className="rounded-xl bg-zinc-800/80 p-2">
            <p className="mb-2 text-[11px] font-semibold text-zinc-300">{c.title}</p>
            <div className="flex flex-col gap-2">
              {c.cards.map(([n, item, origin]) => (
                <div key={n} className={`rounded-lg p-2 ring-1 ${c.tone}`}>
                  <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-800">
                    {n}
                    <span className="rounded bg-white/80 px-1 text-[9px] font-medium text-zinc-600">{origin}</span>
                  </div>
                  <p className="mt-1 text-[10px] leading-tight text-zinc-600">{item}</p>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Prévia ilustrativa da rota impressa e da página do entregador (só visual, dados fictícios). */
export function RoutePreview() {
  const stops = [
    ['Rua das Flores, 120', 'Centro', 'Cobrar R$ 48,90 · troco p/ 100'],
    ['Av. Brasil, 845', 'São José', 'Já pago (Pix)'],
    ['Rua Sete, 33', 'Boa Vista', 'Cobrar R$ 62,00 no cartão'],
  ];
  return (
    <div aria-hidden className="relative mx-auto flex w-full max-w-md items-start justify-center gap-4 py-4">
      {/* folha da rota (80 mm) */}
      <div className="w-56 shrink-0 rotate-[-2deg] bg-white p-4 font-mono text-[10px] leading-snug text-zinc-900 shadow-2xl ring-1 ring-zinc-200">
        <p className="text-center text-sm font-black">ROTA DE ENTREGA</p>
        <p className="text-center text-zinc-600">Bella Pizza · João · 19:40</p>
        <p className="my-2 border-y border-dashed border-zinc-400 py-1 text-center font-bold">3 entregas · cobrar R$ 110,90</p>
        {stops.map(([street, hood, pay], i) => (
          <div key={street} className="border-b border-dashed border-zinc-300 py-1.5">
            <p className="flex items-center gap-1.5 font-bold">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[9px] text-white">{i + 1}</span>
              {street}
              <span className="ml-auto h-3 w-3 shrink-0 border border-zinc-900" />
            </p>
            <p className="pl-5 text-zinc-600">{hood}</p>
            <p className="pl-5 font-bold">{pay}</p>
          </div>
        ))}
        <span className="mx-auto mt-2 grid h-12 w-12 grid-cols-4 gap-0.5 bg-white p-0.5 ring-1 ring-zinc-300">
          {Array.from({ length: 16 }, (_, i) => (
            <span key={i} className={[0, 3, 5, 6, 9, 10, 12, 15].includes(i) ? 'bg-zinc-900' : 'bg-white'} />
          ))}
        </span>
      </div>
      {/* página do entregador no celular */}
      <div className="mt-10 hidden w-44 shrink-0 flex-col gap-2 rounded-[1.4rem] bg-zinc-100 p-2 shadow-2xl ring-8 ring-zinc-900 sm:flex">
        <div className="rounded-lg bg-[#c62828] px-2 py-1.5 text-[10px] font-semibold text-white">Rota de João · 1 de 3 entregues</div>
        <div className="rounded-xl bg-white p-2 text-[10px] shadow-sm">
          <p className="font-semibold text-zinc-900">2 · Av. Brasil, 845</p>
          <p className="text-zinc-500">São José</p>
          <p className="mt-1 rounded bg-emerald-50 px-1.5 py-1 font-semibold text-emerald-800">Já pago: não cobrar</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1 text-center font-medium text-white">
            <span className="rounded bg-zinc-900 py-1">Maps</span>
            <span className="rounded bg-sky-600 py-1">Waze</span>
          </div>
          <p className="mt-1 rounded bg-emerald-600 py-1 text-center font-semibold text-white">✓ Entreguei</p>
        </div>
      </div>
    </div>
  );
}

export const ROUTE_POINTS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Route, title: 'Ordem mais curta', text: 'Ao juntar pedidos, o sistema calcula o caminho saindo da loja e mostra quantos km economizou.' },
  { icon: ListOrdered, title: 'Você decide quem recebe primeiro', text: 'Mude a ordem com um toque. Se o motoboy já está na rua, as novas entregas entram na mesma rota.' },
  { icon: Printer, title: 'Rota impressa', text: 'Folha numerada com endereço, referência, telefone, valor a cobrar e troco, pronta para a térmica.' },
  {
    icon: QrCode,
    title: 'QR na comanda',
    text: 'O entregador aponta a câmera e abre o endereço no Google Maps ou no Waze, com o valor a cobrar e os itens do pedido, mesmo se a impressora ficar sem papel.',
  },
  { icon: CheckCircle2, title: '"Entreguei" pelo celular', text: 'A rota vai pelo WhatsApp. Cada entrega confirmada pelo motoboy conclui o pedido no seu quadro.' },
  { icon: MapPinned, title: 'Entregador no mapa', text: 'Veja onde cada motoboy está e as paradas que faltam, atualizado a cada 2 minutos enquanto a rota está aberta no celular dele.' },
  {
    icon: Smartphone,
    title: 'App do entregador',
    text: 'O motoboy entra com o código da sua loja e vê as entregas e quanto tem a receber, de todas as lojas em que trabalha. Você aprova cada um.',
  },
];

/** Ilustração (só visual): arte de stories gerada pelo Divulgar + cupom aplicado na sacola. */
export function GrowthPreview() {
  return (
    <div aria-hidden className="relative mx-auto flex w-full max-w-md items-end justify-center gap-4 py-4">
      {/* arte de stories de uma pizzaria fictícia (a marca é a da loja, não a nossa) */}
      <div className="flex aspect-[9/16] w-52 shrink-0 flex-col justify-between rounded-[1.6rem] bg-[#c62828] p-4 text-white shadow-2xl ring-8 ring-zinc-900">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-sm font-black text-[#c62828]">B</span>
          <span className="text-xs font-semibold">Bella Pizza</span>
        </div>
        <div className="flex flex-col items-center gap-2 text-center">
          <p className="text-lg font-black leading-tight">Ganhe R$ 10 no seu primeiro pedido</p>
          <div className="w-full rounded-xl border-2 border-dashed border-[#5d0f0f] bg-white px-2 py-3 text-zinc-900">
            <p className="text-[9px] font-bold tracking-[0.2em] text-zinc-500">USE O CUPOM</p>
            <p className="text-xl font-black">PRIMEIRA10</p>
          </div>
          <p className="text-[10px] opacity-90">Válido até 31/12</p>
        </div>
        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs font-black">Peça pelo link</p>
            <p className="text-[9px] opacity-80">bellapizza.com.br</p>
          </div>
          <span className="grid h-10 w-10 grid-cols-3 gap-0.5 rounded bg-white p-1">
            {Array.from({ length: 9 }, (_, i) => (
              <span key={i} className={i % 2 ? 'bg-white' : 'bg-zinc-900'} />
            ))}
          </span>
        </div>
      </div>
      {/* cupom aplicado na finalização */}
      <div className="mb-8 hidden w-48 shrink-0 rounded-2xl bg-white p-3 text-xs shadow-xl ring-1 ring-zinc-200 sm:block">
        <p className="mb-2 font-semibold text-zinc-900">Finalizar pedido</p>
        <div className="mb-2 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1.5">
          <p className="font-semibold text-zinc-900">PRIMEIRA10 · <span className="font-normal text-emerald-700">− R$ 10,00</span></p>
          <p className="text-[10px] text-zinc-500">Cupom aplicado</p>
        </div>
        <div className="flex justify-between text-zinc-500">
          <span>Subtotal</span>
          <span>R$ 59,90</span>
        </div>
        <div className="flex justify-between text-emerald-700">
          <span>Desconto</span>
          <span>− R$ 10,00</span>
        </div>
        <div className="mt-1 flex justify-between font-semibold text-zinc-900">
          <span>Total</span>
          <span>R$ 49,90</span>
        </div>
      </div>
    </div>
  );
}


/** Ilustração (só visual, dados fictícios): sacola com o cartão fidelidade, o "Peça também" e o aviso no celular. */
export function LoyaltyPreview() {
  return (
    <div aria-hidden className="relative mx-auto flex w-full max-w-md items-start justify-center gap-4 py-4">
      <div className="flex w-60 shrink-0 flex-col gap-2 rounded-[1.6rem] bg-zinc-100 p-3 text-[11px] shadow-2xl ring-8 ring-zinc-900">
        <p className="text-sm font-semibold text-zinc-900">Sua sacola</p>
        <div className="flex justify-between rounded-xl bg-white p-2 shadow-sm">
          <span>1× Pizza Grande Calabresa</span>
          <span className="font-semibold">R$ 59,90</span>
        </div>
        <div className="rounded-xl bg-white p-2 shadow-sm">
          <p className="mb-1.5 font-semibold text-zinc-900">Peça também</p>
          <div className="grid grid-cols-2 gap-1.5">
            {[['Coca 2 L', 'R$ 14,00'], ['Pudim', 'R$ 10,00']].map(([n, p]) => (
              <div key={n} className="rounded-lg bg-zinc-50 p-1.5 ring-1 ring-zinc-200">
                <span className="mb-1 block h-8 rounded bg-zinc-200" />
                <p className="font-medium">{n}</p>
                <p className="text-zinc-500">{p} <span className="float-right font-bold text-[#c62828]">+</span></p>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl bg-[#c62828]/10 p-2 ring-1 ring-[#c62828]/30">
          <p className="font-semibold text-zinc-900">Seus pontos · 140</p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white ring-1 ring-zinc-300">
            <span className="block h-full w-[70%] bg-[#c62828]" />
          </div>
          <p className="mt-1 text-zinc-600">Faltam 60 para ganhar R$ 20,00</p>
        </div>
        <p className="rounded-xl bg-[#c62828] py-2 text-center text-xs font-semibold text-white">Continuar · R$ 59,90</p>
      </div>
      {/* aviso no celular */}
      <div className="mt-12 hidden w-44 shrink-0 flex-col gap-2 sm:flex">
        <div className="rounded-2xl bg-white/95 p-2.5 text-[10px] shadow-xl ring-1 ring-zinc-200">
          <p className="font-semibold text-zinc-900">Bella Pizza · agora</p>
          <p className="text-zinc-600">Seu pedido saiu para entrega! 🛵</p>
        </div>
        <div className="rounded-2xl bg-white/95 p-2.5 text-[10px] shadow-xl ring-1 ring-zinc-200">
          <p className="font-semibold text-zinc-900">Como foi o pedido?</p>
          <p className="text-base leading-none text-amber-400">★★★★★</p>
        </div>
      </div>
    </div>
  );
}
