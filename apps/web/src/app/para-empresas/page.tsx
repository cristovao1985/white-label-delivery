import type { Metadata } from 'next';
import Link from 'next/link';
import { BarChart3, Bike, Globe, LayoutDashboard, MapPinned, Plug, Search, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { SignupRequestForm } from '@/components/site/signup-request-form';
import { SiteShell } from '@/components/site/site-shell';
import { PLATFORM_NAME } from '@/lib/platform';

export const metadata: Metadata = {
  title: `${PLATFORM_NAME} para empresas · delivery com a sua marca`,
  description: 'Cardápio online com a sua marca, pedidos de todas as plataformas num só quadro, entregadores e relatórios.',
  icons: { icon: '/oxe-icon.svg' },
};

const MODULES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Globe,
    title: 'Catálogo online com a sua marca',
    text: 'Seu logo, suas cores e seu endereço: suamarca.com.br ou um subdomínio pronto. Entrega, retirada e pedido na mesa.',
  },
  {
    icon: UtensilsCrossed,
    title: 'Cardápio completo',
    text: 'Complementos obrigatórios e opcionais, tamanhos e sabores com meio a meio, fotos e tabela de preços colada direto do Excel.',
  },
  {
    icon: LayoutDashboard,
    title: 'Quadro de pedidos ao vivo',
    text: 'Pedido, Fazendo, Entrega e Concluído. Aviso sonoro, arrastar entre colunas e comanda impressa na térmica.',
  },
  {
    icon: Plug,
    title: 'Todas as origens num lugar só',
    text: 'iFood, 99Food, WhatsApp, telefone e balcão no mesmo quadro. O atendente lança o pedido em segundos.',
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
    text: 'Quanto vendi hoje, evolução por dia, horários de pico, dias mais fortes e os itens mais vendidos.',
  },
  {
    icon: Search,
    title: 'Vitrine no marketplace',
    text: 'Se quiser, sua loja aparece na busca da cidade: clientes acham você pelo nome ou pelo produto.',
  },
];

const STEPS = [
  { title: 'Solicite acesso', text: 'Preencha o formulário. Não precisa de cartão nem de contrato para conversar.' },
  { title: 'Montamos com você', text: 'Criamos sua conta, configuramos sua marca e ajudamos a subir o cardápio.' },
  { title: 'Divulgue e venda', text: 'Compartilhe seu link no Instagram e no WhatsApp e acompanhe os pedidos ao vivo.' },
];

const FAQ = [
  { q: 'Preciso ter um domínio próprio?', a: 'Não. Sua loja já nasce num endereço pronto. Se tiver um domínio (ex.: pedidos.suamarca.com.br), dá para usar.' },
  { q: 'Funciona junto com o iFood?', a: 'Sim. Os pedidos do iFood e de outras plataformas entram no mesmo quadro que os do seu site, WhatsApp e balcão.' },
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
              Cardápio online, pedidos de todas as plataformas num só quadro, entregadores e relatórios. No seu endereço, com seu logo e suas cores.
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
                <h3 className="font-semibold">{m.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-600">{m.text}</p>
              </article>
            ))}
          </div>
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
