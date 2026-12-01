import type { Metadata } from 'next';
import Link from 'next/link';
import {
  BarChart3,
  Bike,
  CheckCircle2,
  Globe,
  ImageIcon,
  LayoutDashboard,
  ListOrdered,
  MapPinned,
  Plug,
  Printer,
  QrCode,
  Route,
  Search,
  Smartphone,
  TicketPercent,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { SignupRequestForm } from '@/components/site/signup-request-form';
import { SiteShell } from '@/components/site/site-shell';
import { PLATFORM_NAME } from '@/lib/platform';

export const metadata: Metadata = {
  title: `${PLATFORM_NAME} para empresas · delivery com a sua marca`,
  description: 'Cardápio online com a sua marca, pedidos num só quadro, cupons de desconto, artes para redes sociais, rotas de entrega para o motoboy e relatórios.',
  icons: { icon: '/oxe-icon.svg' },
};

const MODULES: { icon: LucideIcon; title: string; text: string; badge?: string }[] = [
  {
    icon: Globe,
    title: 'Catálogo online com a sua marca',
    text: 'Seu logo, suas cores e seu endereço: suamarca.com.br ou um subdomínio pronto. Entrega, retirada e pedido na mesa.',
  },
  {
    icon: UtensilsCrossed,
    title: 'Cardápio completo',
    text: 'Complementos obrigatórios e opcionais, tamanhos e sabores com meio a meio (pizza, açaí, bebidas), fotos e preços colados do Excel.',
  },
  {
    icon: LayoutDashboard,
    title: 'Quadro de pedidos ao vivo',
    text: 'Pedido, Fazendo, Entrega e Concluído. Arrastar entre colunas, comanda impressa na térmica e aviso de pedido novo em qualquer tela.',
  },
  {
    icon: TicketPercent,
    title: 'Cupons de desconto',
    text: 'Percentual, valor fixo ou frete grátis. Pedido mínimo, validade, limite por cliente e só no primeiro pedido.',
  },
  {
    icon: ImageIcon,
    title: 'Artes para redes sociais',
    text: 'Produto em destaque, promoção, cupom e frete grátis com a sua marca, prontos para Instagram, Facebook e WhatsApp.',
    badge: 'Novo',
  },
  {
    icon: Plug,
    title: 'Todos os canais num quadro',
    text: 'Pedidos do site, WhatsApp, telefone e balcão juntos. Os do iFood e outros apps o atendente lança em segundos.',
  },
  {
    icon: Route,
    title: 'Rota de entrega organizada',
    text: 'Ordem mais curta das entregas, você define quem recebe primeiro e imprime a rota para o motoboy. Comanda com QR que abre o mapa.',
    badge: 'Novo',
  },
  {
    icon: Bike,
    title: 'Entregadores e acerto',
    text: 'Quem levou cada pedido, taxa por entrega, diária ou 100% da taxa. Acerto no fim do dia ou do mês, sem planilha.',
  },
  {
    icon: MapPinned,
    title: 'Várias lojas e áreas de entrega',
    text: 'Horários que viram a madrugada, bairros com taxa e tempo próprios, loja pausada com um clique.',
  },
  {
    icon: BarChart3,
    title: 'Relatórios que respondem',
    text: 'Quanto vendi hoje, evolução por dia, horários de pico, dias mais fortes, mais vendidos e o resultado de cada cupom.',
  },
  {
    icon: Search,
    title: 'Vitrine no marketplace',
    text: 'Se quiser, sua loja aparece na busca da cidade: clientes acham você pelo nome ou pelo produto.',
  },
  {
    icon: Smartphone,
    title: 'Tudo pelo celular',
    text: 'Catálogo e painel funcionam no celular, no tablet e no computador, sem instalar nada.',
  },
];

const STEPS = [
  { title: 'Solicite acesso', text: 'Preencha o formulário. Não precisa de cartão nem de contrato para conversar.' },
  { title: 'Montamos com você', text: 'Criamos sua conta, configuramos sua marca e ajudamos a subir o cardápio.' },
  { title: 'Divulgue e venda', text: 'Compartilhe seu link no Instagram e no WhatsApp e acompanhe os pedidos ao vivo.' },
];

const FAQ = [
  { q: 'Preciso ter um domínio próprio?', a: 'Não. Sua loja já nasce num endereço pronto. Se tiver um domínio (ex.: pedidos.suamarca.com.br), dá para usar.' },
  { q: 'Funciona junto com o iFood?', a: 'Sim. Os pedidos do iFood e de outros apps são lançados em segundos no mesmo quadro do seu site, WhatsApp e balcão, com a origem marcada em cada pedido.' },
  { q: 'Consigo fazer promoções e cupons?', a: 'Sim. Você cria cupons de valor, percentual ou frete grátis, com pedido mínimo, validade e limite por cliente, e acompanha quantos pedidos cada um trouxe.' },
  { q: 'Preciso de designer para divulgar?', a: 'Não. Em Divulgar, você escolhe o produto ou o cupom e o sistema gera a arte com o seu logo e as suas cores, com legenda pronta e QR Code do cardápio.' },
  {
    q: 'Como o motoboy sabe a ordem das entregas?',
    a: 'O sistema monta a ordem mais curta saindo da loja, e você pode mudar quem recebe primeiro. A rota sai impressa e numerada (com endereço, telefone, valor a cobrar e troco) e também vai pelo WhatsApp, com o mapa de cada parada e o botão "Entreguei".',
  },
  { q: 'Tenho mais de uma loja. Atende?', a: 'Sim. Cada loja tem endereço, horários, bairros de entrega e cardápio próprios, tudo numa conta só.' },
  { q: 'Funciona no celular?', a: 'O painel e o catálogo funcionam no celular, no tablet e no computador, sem instalar nada.' },
  { q: 'Quanto custa?', a: 'Depende do número de lojas e dos módulos. Preencha o formulário e enviamos uma proposta para o seu caso.' },
];

/** Prévia ilustrativa do quadro de pedidos (só visual). */
function BoardPreview() {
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
function RoutePreview() {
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

const ROUTE_POINTS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Route, title: 'Ordem mais curta', text: 'Ao juntar pedidos, o sistema calcula o caminho saindo da loja e mostra quantos km economizou.' },
  { icon: ListOrdered, title: 'Você decide quem recebe primeiro', text: 'Mude a ordem com um toque. Se o motoboy já está na rua, as novas entregas entram na mesma rota.' },
  { icon: Printer, title: 'Rota impressa', text: 'Folha numerada com endereço, referência, telefone, valor a cobrar e troco, pronta para a térmica.' },
  { icon: QrCode, title: 'QR na comanda', text: 'O entregador aponta a câmera e abre o endereço no Google Maps ou no Waze, com o valor a cobrar.' },
  { icon: CheckCircle2, title: '"Entreguei" pelo celular', text: 'A rota vai pelo WhatsApp. Cada entrega confirmada pelo motoboy conclui o pedido no seu quadro.' },
];

/** Ilustração (só visual): arte de stories gerada pelo Divulgar + cupom aplicado na sacola. */
function GrowthPreview() {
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

export default function ForBusinessPage() {
  return (
    <SiteShell>
      {/* hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-yellow-50 to-white">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:py-20 lg:grid-cols-2">
          <div className="flex flex-col gap-6">
            <span className="w-fit rounded-full bg-white px-3 py-1 text-xs font-medium text-zinc-700 ring-1 ring-zinc-200">Para pizzarias, hamburguerias, açaí, restaurantes e mercados</span>
            <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              Seu delivery com a <span className="rounded-lg bg-brand px-2 text-brand-contrast">sua marca</span>.
            </h1>
            <p className="max-w-xl text-lg text-zinc-600">
              Cardápio online, pedidos num só quadro, cupons, artes para o Instagram, rotas de entrega e relatórios. No seu endereço, com seu logo e suas cores.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="#solicitar" className="rounded-xl bg-brand px-6 py-3 font-semibold text-brand-contrast shadow-sm hover:brightness-95">
                Solicitar acesso
              </Link>
              <Link href="#modulos" className="rounded-xl bg-white px-6 py-3 font-semibold text-zinc-800 ring-1 ring-zinc-300 hover:bg-zinc-50">
                Ver os módulos
              </Link>
            </div>
          </div>
          <BoardPreview />
        </div>
      </section>

      {/* módulos */}
      <section id="modulos" className="scroll-mt-16 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4">
          <div className="mb-10 max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-wide text-amber-700">Módulos</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight">Tudo o que a operação de delivery precisa</h2>
            <p className="mt-3 text-zinc-600">Do cardápio ao acerto com o entregador, num sistema só e pensado para quem está no balcão.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {MODULES.map((m) => (
              <article key={m.title} className="rounded-2xl bg-white p-5 ring-1 ring-zinc-200 transition hover:shadow-md">
                <span className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-brand-contrast">
                  <m.icon aria-hidden className="h-5 w-5" strokeWidth={1.75} />
                </span>
                <h3 className="flex items-center gap-2 font-semibold">
                  {m.title}
                  {m.badge && <span className="rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold uppercase text-brand-contrast">{m.badge}</span>}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-600">{m.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* destaque: rotas de entrega */}
      <section id="entregas" className="scroll-mt-16 overflow-hidden bg-yellow-50 py-16 sm:py-20">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 lg:grid-cols-2">
          <RoutePreview />
          <div className="flex min-w-0 flex-col gap-5">
            <span className="w-fit rounded-full bg-zinc-900 px-3 py-1 text-xs font-bold uppercase text-white">Novidade</span>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">O motoboy sai sabendo a ordem certa</h2>
            <p className="text-lg text-zinc-600">
              Junte os pedidos, veja a rota mais curta, ajuste quem recebe primeiro e imprima. Menos volta, menos ligação perguntando o endereço e cobrança certa
              em cada porta.
            </p>
            <ul className="flex flex-col gap-4">
              {ROUTE_POINTS.map((p) => (
                <li key={p.title} className="flex gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-contrast">
                    <p.icon aria-hidden className="h-5 w-5" strokeWidth={1.75} />
                  </span>
                  <span>
                    <strong className="block text-zinc-900">{p.title}</strong>
                    <span className="text-sm text-zinc-600">{p.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* destaque: cupons + artes, o canal próprio sem comissão */}
      <section className="overflow-hidden bg-zinc-900 py-16 text-white sm:py-20">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-5">
            <span className="w-fit rounded-full bg-brand px-3 py-1 text-xs font-bold uppercase text-brand-contrast">Canal próprio</span>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Venda mais pelo seu canal, sem pagar comissão</h2>
            <p className="text-lg text-white/75">
              Crie um cupom, gere a arte com a sua marca em segundos e poste no Instagram, nos Stories e no Status do WhatsApp. O cliente pede pelo seu link, e o
              desconto sai na hora.
            </p>
            <ul className="flex flex-col gap-3 text-white/85">
              <li className="flex gap-3">
                <TicketPercent aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
                <span>
                  <strong className="text-white">Cupons com regra:</strong> primeiro pedido, frete grátis, pedido mínimo, validade e limite por cliente.
                </span>
              </li>
              <li className="flex gap-3">
                <ImageIcon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
                <span>
                  <strong className="text-white">Artes prontas</strong> para feed e stories, com foto do produto, preço de/por, legenda e QR Code do cardápio.
                </span>
              </li>
              <li className="flex gap-3">
                <BarChart3 aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
                <span>
                  <strong className="text-white">Resultado medido:</strong> quantos pedidos, clientes e quanto faturou cada cupom.
                </span>
              </li>
            </ul>
            <p className="rounded-xl bg-white/5 p-4 text-sm text-white/70 ring-1 ring-white/10">
              Dica: coloque um panfleto com o QR Code e um cupom nos pedidos que saem pelo iFood. O cliente volta pelo seu site, e você deixa de pagar a comissão.
            </p>
          </div>
          <GrowthPreview />
        </div>
      </section>

      {/* como funciona */}
      <section className="bg-zinc-50 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-3xl font-bold tracking-tight">Como começar</h2>
          <ol className="mt-10 grid gap-6 sm:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex flex-col gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand font-bold text-brand-contrast">{i + 1}</span>
                <h3 className="text-lg font-semibold">{s.title}</h3>
                <p className="text-zinc-600">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* formulário */}
      <section id="solicitar" className="scroll-mt-16 py-16 sm:py-20">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 lg:grid-cols-[1fr_1.4fr]">
          <div className="flex flex-col gap-4">
            <p className="text-sm font-semibold uppercase tracking-wide text-amber-700">Solicitar acesso</p>
            <h2 className="text-3xl font-bold tracking-tight">Vamos montar o seu delivery</h2>
            <p className="text-zinc-600">
              As contas são criadas pela nossa equipe. Conte um pouco sobre o seu negócio e falamos com você para configurar sua marca, suas lojas e o cardápio.
            </p>
            <ul className="mt-2 flex flex-col gap-2 text-sm text-zinc-700">
              <li>✓ Ajuda para cadastrar o cardápio</li>
              <li>✓ Sua marca no catálogo desde o primeiro dia</li>
              <li>✓ Funciona junto com as plataformas que você já usa</li>
            </ul>
          </div>
          <SignupRequestForm />
        </div>
      </section>

      {/* perguntas */}
      <section className="bg-zinc-50 py-16 sm:py-20">
        <div className="mx-auto max-w-3xl px-4">
          <h2 className="text-3xl font-bold tracking-tight">Perguntas frequentes</h2>
          <div className="mt-8 divide-y divide-zinc-200 rounded-2xl bg-white ring-1 ring-zinc-200">
            {FAQ.map((f) => (
              <details key={f.q} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {f.q}
                  <span className="text-xl text-zinc-400 transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-zinc-600">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
