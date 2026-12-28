import type { Metadata } from 'next';
import Link from 'next/link';

import { BarChart3, ImageIcon, TicketPercent } from 'lucide-react';
import { BoardPreview, GrowthPreview, LOYALTY_POINTS, LoyaltyPreview, MODULES, ROUTE_POINTS, RoutePreview, STEPS } from '@/components/site/business';
import { Clients, SalesWhatsApp, salesLink, Switches, TrustFacts } from '@/components/site/sales';
import { SignupRequestForm } from '@/components/site/signup-request-form';
import { JsonLd } from '@/components/site/json-ld';
import { SiteShell } from '@/components/site/site-shell';
import { COMPANY } from '@/lib/company';
import { LANDINGS } from '@/lib/landings';
import { PLATFORM_NAME } from '@/lib/platform';
import { organizationData, pageMeta } from '@/lib/seo';

export const metadata: Metadata = {
  ...pageMeta('/para-empresas', `Cardápio digital e sistema de delivery sem comissão | ${PLATFORM_NAME}`, 'Cardápio online com a sua marca, pedidos do link, WhatsApp, mesa e balcão no mesmo quadro, sem comissão no seu link. A nossa equipe ajuda a montar.'),
  icons: { icon: '/oxe-icon.svg' },
};

const FAQ = [
  { q: 'Vocês cobram comissão por pedido?', a: 'Não. Nos pedidos do seu link, a venda é toda sua. Os pedidos que vêm do iFood, da 99Food e da Quero continuam com a cobrança de cada aplicativo.' },
  ...(COMPANY.supportHours ? [{ q: 'E se eu precisar de ajuda?', a: `Você fala com a nossa equipe. Atendimento: ${COMPANY.supportHours}.` }] : []),
  { q: 'Preciso ter um domínio próprio?', a: 'Não. Sua loja já nasce num endereço pronto. Se tiver um domínio (ex.: pedidos.suamarca.com.br), dá para usar.' },
  {
    q: 'Funciona junto com o iFood, a 99Food e a Quero Delivery?',
    a: 'Sim. Com a integração ligada, os pedidos desses apps entram sozinhos no mesmo quadro do seu site, WhatsApp e balcão, com a origem marcada, e cada etapa que você avança (aceito, pronto, saiu, entregue ou cancelado) é avisada ao app. Os de outros apps o atendente lança em segundos.',
  },
  {
    q: 'Consigo ver onde está o entregador?',
    a: 'Sim. Durante a rota, o celular do motoboy manda a posição a cada 2 minutos e você acompanha no mapa, junto com as entregas que faltam. A localização é usada só durante a entrega.',
  },
  {
    q: 'Dá para saber se o Instagram traz pedidos?',
    a: 'Sim. Você usa um link do cardápio para cada rede (Instagram, Facebook, Google, WhatsApp, panfleto) e o relatório mostra quantos pedidos e quanto faturou cada uma.',
  },
  { q: 'Consigo fazer promoções e cupons?', a: 'Sim. Você cria cupons de valor, percentual ou frete grátis, com pedido mínimo, validade e limite por cliente, e acompanha quantos pedidos cada um trouxe.' },
  { q: 'Preciso de designer para divulgar?', a: 'Não. Em Divulgar, você escolhe o produto ou o cupom e o sistema gera a arte com o seu logo e as suas cores, com legenda pronta e QR Code do cardápio.' },
  {
    q: 'Como o motoboy sabe a ordem das entregas?',
    a: 'O sistema monta a ordem mais curta saindo da loja, e você pode mudar quem recebe primeiro. A rota sai impressa e numerada (com endereço, telefone, valor a cobrar e troco) e também vai pelo WhatsApp, com o mapa de cada parada e o botão "Entreguei".',
  },
  {
    q: 'Meus motoboys são terceirizados. Eles conseguem conferir o que têm a receber?',
    a: 'Sim. O motoboy instala o app do entregador, entra com o código ou o QR da sua loja e você aprova. Ele vê as entregas, o veículo cadastrado e quanto tem a receber de cada loja, pela mesma conta do seu acerto. Se você encerrar o acesso, ele continua vendo o que falta receber até você pagar.',
  },
  {
    q: 'Já vendo pelo iFood ou uso Cardápio Web, Anota AI ou Sisfood. Preciso cadastrar tudo de novo?',
    a: 'Não. Com a loja ligada ao iFood, à 99Food ou à Quero, o cardápio vem direto de lá com um toque. Do Cardápio Web, do Anota AI e do Sisfood, você exporta o arquivo e importa aqui: produtos, fotos, preços, complementos e, quando o arquivo traz, os bairros com a taxa. Também dá para importar uma planilha do Excel.',
  },
  {
    q: 'Tenho como divulgar o cardápio dentro da loja?',
    a: 'Sim. Em Divulgar, você gera uma placa 10×15 cm com o QR Code do cardápio e a sua marca, pronta para imprimir e colocar no balcão ou nas mesas. Os pedidos que chegam por ela aparecem como panfleto no relatório.',
  },
  {
    q: 'Dá para trocar a comanda de papel por uma tela na cozinha?',
    a: 'Sim. O monitor da cozinha mostra os pedidos em preparo numa TV ou tablet, com o tempo de cada um e as observações em destaque. A TV se conecta com um código, sem login, e você escolhe se ela é da cozinha ou do bar: cada uma vê só os itens dela. Tocou em Pronto, o quadro de pedidos atualiza sozinho.',
  },
  {
    q: 'Posso ter um totem de autoatendimento?',
    a: 'Sim. Um tablet ou uma tela com toque abre o seu cardápio em tela cheia. O cliente escolhe comer ali ou levar, monta o pedido, recebe a senha e paga no caixa.',
  },
  {
    q: 'Vendo fiado para funcionários e clientes conhecidos. Dá para controlar?',
    a: 'Sim. O pedido entra na conta da pessoa, com limite se você quiser. Ela paga tudo ou uma parte, e o valor entra no caixa do dia do pagamento. O fiado do entregador pode ser descontado no acerto dele.',
  },
  { q: 'Dá para aceitar encomendas para outro dia?', a: 'Sim. Ligando o pedido agendado na loja, o cliente escolhe o dia e o horário (até 7 dias), mesmo com a loja fechada. O pedido chega na hora com o horário marcado.' },
  { q: 'Como faço o cliente voltar a pedir?', a: 'Com o programa de pontos (ou o cartão de selos, se preferir), os cupons e o "Peça também" na sacola. O cliente ainda recebe aviso no celular a cada etapa do pedido.' },
  { q: 'Tenho mais de uma loja. Atende?', a: 'Sim. Cada loja tem endereço, horários, bairros de entrega e cardápio próprios, tudo numa conta só. Cada pessoa da equipe vê só as lojas em que trabalha.' },
  { q: 'Funciona no celular?', a: 'O painel e o catálogo funcionam no celular, no tablet e no computador, sem instalar nada.' },
  { q: 'Quanto custa?', a: 'Depende do número de lojas e dos módulos. Preencha o formulário e enviamos uma proposta para o seu caso.' },
];

/** Funções mostradas de início, nesta ordem. */
const MAIN = ['Catálogo online com a sua marca', 'Traga o cardápio que você já tem', 'Quadro de pedidos ao vivo', 'iFood, 99Food e Quero', 'Cupons e "Peça também"', 'Rota e entregador no mapa'].flatMap((t) => MODULES.filter((m) => m.title === t));

function ModuleGrid({ items }: { items: typeof MODULES }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((m) => (
        <article key={m.title} className="rounded-2xl bg-white p-5 ring-1 ring-zinc-200">
          <span className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-brand-contrast">
            <m.icon aria-hidden className="h-5 w-5" strokeWidth={1.75} />
          </span>
          <h3 className="font-semibold">{m.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">{m.text}</p>
        </article>
      ))}
    </div>
  );
}

export default function ForBusinessPage() {
  return (
    <SiteShell>
      <JsonLd data={organizationData} />
      {/* hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-yellow-50 to-white">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:py-20 lg:grid-cols-2">
          <div className="flex flex-col gap-6">
            <h1 className="text-[2rem] font-bold leading-tight tracking-tight sm:text-5xl">
              Receba pedidos no seu link, <span className="mt-1 inline-block rounded-lg bg-brand px-2 text-brand-contrast">sem pagar comissão</span>
            </h1>
            <p className="max-w-xl text-lg text-zinc-600">
              O cliente pede pelo seu cardápio, com o seu logo, e o pedido cai na sua tela. Você manda o cardápio que já tem, e a nossa equipe ajuda a montar tudo.
            </p>
            <div className="flex flex-wrap gap-3">
              <SalesWhatsApp />
              <Link href="#solicitar" className="rounded-xl bg-brand px-6 py-3 text-center font-semibold text-brand-contrast shadow-sm hover:brightness-95">
                Quero na minha loja
              </Link>
              {!salesLink && (
                <Link href="#como-comecar" className="rounded-xl bg-white px-6 py-3 text-center font-semibold text-zinc-800 ring-1 ring-zinc-300 hover:bg-zinc-50">
                  Ver como funciona
                </Link>
              )}
            </div>
            <p className="flex flex-wrap gap-x-4 text-sm text-zinc-700">
              {Object.entries(LANDINGS).map(([slug, l]) => (
                <Link key={slug} href={`/para-empresas/${slug}`} className="py-2 underline underline-offset-2">
                  {l.label}
                </Link>
              ))}
            </p>
          </div>
          <div>
            <BoardPreview />
            <p className="mt-3 text-center text-xs text-zinc-500">Tela de exemplo, com pedidos fictícios</p>
          </div>
        </div>
      </section>

      <Switches />

      {/* como funciona */}
      <section id="como-comecar" className="scroll-mt-16 bg-zinc-50 py-16 sm:py-20">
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
          <TrustFacts />
        </div>
      </section>

      <Clients />

      {/* módulos: os que mais pesam na decisão; o resto fica a um toque */}
      <section id="modulos" className="scroll-mt-16 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="mb-10 max-w-2xl text-3xl font-bold tracking-tight">O que você usa no dia a dia</h2>
          <ModuleGrid items={MAIN} />
          <details className="group mt-6">
            <summary className="mx-auto flex w-fit cursor-pointer list-none rounded-xl px-6 py-3 font-semibold text-zinc-800 ring-1 ring-zinc-300 hover:bg-zinc-50">
              <span className="group-open:hidden">Ver tudo o que o sistema faz</span>
              <span className="hidden group-open:inline">Mostrar menos</span>
            </summary>
            <div className="mt-6">
              <ModuleGrid items={MODULES.filter((m) => !MAIN.includes(m))} />
            </div>
          </details>
        </div>
      </section>

      {/* destaque: rotas de entrega */}
      <section id="entregas" className="scroll-mt-16 overflow-hidden bg-yellow-50 py-16 sm:py-20">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 lg:grid-cols-2">
          <RoutePreview />
          <div className="flex min-w-0 flex-col gap-5">
            <span className="w-fit rounded-full bg-zinc-900 px-3 py-1 text-xs font-bold uppercase text-white">Entregas</span>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">O motoboy sai sabendo a ordem certa</h2>
            <p className="text-lg text-zinc-600">
              Junte os pedidos, veja a rota mais curta, ajuste quem recebe primeiro e imprima. Durante a entrega, acompanhe no mapa onde ele está. Menos volta,
              menos ligação perguntando o endereço e cobrança certa em cada porta.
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
                  <strong className="text-white">Resultado medido:</strong> quanto faturou cada cupom e cada rede (Instagram, Facebook, Google…), com um link do cardápio para cada uma.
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

      {/* destaque: o cliente volta (fidelidade, peça também, agendado, aviso, avaliação) */}
      <section id="fidelizar" className="scroll-mt-16 overflow-hidden py-16 sm:py-20">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 lg:grid-cols-2">
          <LoyaltyPreview />
          <div className="flex min-w-0 flex-col gap-5">
            <span className="w-fit rounded-full bg-zinc-900 px-3 py-1 text-xs font-bold uppercase text-white">Novidade</span>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Quem pede uma vez, volta a pedir</h2>
            <p className="text-lg text-zinc-600">
              Pontos que viram prêmio, sugestões na sacola, encomenda com hora marcada e aviso no celular. Seu cliente tem motivos para pedir de novo pelo seu link, não
              pelo aplicativo.
            </p>
            <ul className="flex flex-col gap-4">
              {LOYALTY_POINTS.map((p) => (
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

      {/* formulário */}
      <section id="solicitar" className="scroll-mt-16 py-16 sm:py-20">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 lg:grid-cols-[1fr_1.4fr]">
          <div className="flex flex-col gap-4">
            <h2 className="text-3xl font-bold tracking-tight">Vamos montar o seu delivery</h2>
            <p className="text-zinc-600">
              As contas são criadas pela nossa equipe. Conte um pouco sobre o seu negócio e falamos com você para configurar sua marca, suas lojas e o cardápio.
            </p>
            <ul className="mt-2 flex flex-col gap-2 text-sm text-zinc-700">
              <li>✓ Ajuda para cadastrar o cardápio</li>
              <li>✓ Sua marca no catálogo desde o primeiro dia</li>
              <li>✓ Integração com iFood, 99Food e Quero Delivery</li>
            </ul>
            <SalesWhatsApp className="w-fit">Prefiro falar no WhatsApp</SalesWhatsApp>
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
