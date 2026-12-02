'use client';

import type { ReactNode } from 'react';
import { BadgePercent, CheckCircle2, Megaphone, Smartphone, Store, TicketPercent, Users, type LucideIcon } from 'lucide-react';
import { BoardPreview, GrowthPreview, MODULES, ROUTE_POINTS, RoutePreview, STEPS } from '@/components/site/business';
import { OxeLogo } from '@/components/site/oxe-logo';
import { PLATFORM_NAME } from '@/lib/platform';
import { brl, num, price, savings, type SalesConfig } from '@/lib/sales';

/**
 * Apresentação comercial (A4, várias páginas). Na tela é a prévia; "Baixar PDF" imprime só estas páginas.
 * Tudo vem do formulário de vendas e do conteúdo da landing (components/site/business.tsx).
 */
export function SalesDeck({ c, qr }: { c: SalesConfig; qr: string | null }) {
  const s = savings(c);
  const hasCalc = s.orders > 0 && s.ticket > 0 && s.pct > 0;
  const includes = c.includes.split('\n').map((l) => l.trim()).filter(Boolean);
  const today = new Date().toLocaleDateString('pt-BR');
  const contact = [c.sellerName, c.sellerWhatsapp, c.sellerEmail, c.sellerInstagram].filter((x) => x.trim()).join(' · ');
  const total = 10;

  return (
    <div className="sales-deck flex flex-col items-center gap-6 print:gap-0">
      {/* 1. capa */}
      <Page n={1} total={total} contact={contact} tone="brand" plain>
        <div className="flex h-full flex-col justify-between">
          <OxeLogo size="lg" className="w-fit bg-zinc-900 !text-[#FFCC00]" />
          <div>
            <p className="text-lg font-semibold uppercase tracking-[0.2em] text-zinc-800">{c.prospect.trim() ? 'Proposta comercial' : 'Apresentação comercial'}</p>
            <h1 className="mt-4 text-6xl font-black leading-[1.05] tracking-tight text-zinc-900">
              Seu delivery
              <br />
              com a sua marca.
            </h1>
            <p className="mt-6 max-w-[150mm] text-2xl text-zinc-800">Venda pelo seu próprio canal, sem comissão por pedido, com tudo o que a operação precisa num lugar só.</p>
          </div>
          <div className="flex items-end justify-between gap-6 border-t-2 border-zinc-900/20 pt-6">
            <div>
              {c.prospect.trim() && (
                <>
                  <p className="text-sm uppercase tracking-wide text-zinc-700">Preparada para</p>
                  <p className="text-3xl font-bold text-zinc-900">{c.prospect.trim()}</p>
                  {c.city.trim() && <p className="text-lg text-zinc-800">{c.city.trim()}</p>}
                </>
              )}
            </div>
            <div className="text-right text-sm text-zinc-800">
              <p>{today}</p>
              {c.sellerName.trim() && <p className="font-semibold">{c.sellerName.trim()}</p>}
              {c.sellerWhatsapp.trim() && <p>{c.sellerWhatsapp.trim()}</p>}
            </div>
          </div>
        </div>
      </Page>

      {/* 2. o problema */}
      <Page n={2} total={total} contact={contact} kicker="O desafio" title="Vender só pelos apps custa caro">
        <div className="grid grid-cols-2 gap-6">
          <Point icon={BadgePercent} title="Comissão em todo pedido">
            Cada venda pelo app de delivery paga uma parte para ele, pedido após pedido, mesmo quando o cliente já é seu.
          </Point>
          <Point icon={Users} title="O cliente fica com o app">
            Você não fica com o contato do cliente para chamar de volta, fazer promoção ou fidelizar.
          </Point>
          <Point icon={Store} title="Sua marca no meio de outras">
            No app, a sua loja aparece lado a lado com a concorrência, disputando por preço e posição.
          </Point>
          <Point icon={Megaphone} title="Divulgação que leva para o app">
            O Instagram e o WhatsApp trazem o cliente, mas o pedido vai para o app e paga comissão.
          </Point>
        </div>
        {hasCalc && (
          <div className="mt-10 rounded-3xl bg-zinc-900 p-8 text-white">
            <p className="text-lg text-white/70">
              Com {s.orders.toLocaleString('pt-BR')} pedidos por mês de {brl(s.ticket)} e comissão de {s.pct}%:
            </p>
            <p className="mt-2 text-5xl font-black text-[#FFCC00]">{brl(s.commissionAll)} por mês</p>
            <p className="mt-1 text-xl text-white/80">{brl(s.commissionYear)} por ano só em comissão.</p>
          </div>
        )}
        <div className="mt-8 rounded-3xl border-2 border-dashed border-zinc-300 p-8">
          <p className="text-2xl font-bold text-zinc-900">E se uma parte desses pedidos viesse direto para você?</p>
          <p className="mt-2 text-lg text-zinc-600">
            Não é preciso sair dos apps. Levando só os clientes que já conhecem a sua loja para o seu canal, a comissão desses pedidos fica com você.
            {hasCalc ? ' A conta está na página 8.' : ''}
          </p>
        </div>
      </Page>

      {/* 3. a solução */}
      <Page n={3} total={total} contact={contact} kicker="A solução" title="Seu canal próprio de vendas">
        <p className="max-w-[160mm] text-xl text-zinc-700">
          O {PLATFORM_NAME} dá à sua loja um cardápio online com o seu logo, as suas cores e o seu link. O cliente pede direto com você, e o pedido cai no seu painel.
        </p>
        <div className="mt-8 grid grid-cols-[1fr_1fr] items-center gap-8">
          <ul className="flex flex-col gap-4 text-lg text-zinc-800">
            {[
              'Link e QR Code para Instagram, WhatsApp e panfletos',
              'Entrega, retirada e pedido na mesa',
              'O contato do cliente fica com você',
              'Funciona junto com o iFood: tudo no mesmo quadro',
              'Cupons e artes para trazer o cliente de volta',
            ].map((t) => (
              <Bullet key={t}>{t}</Bullet>
            ))}
          </ul>
          <div className="origin-center scale-[0.95]">
            <GrowthPreview />
          </div>
        </div>
      </Page>

      {/* 4. módulos */}
      <Page n={4} total={total} contact={contact} kicker="Módulos" title="Tudo o que o seu delivery precisa">
        <div className="grid grid-cols-3 gap-4">
          {MODULES.map((m) => (
            <div key={m.title} className="rounded-2xl bg-zinc-50 p-4 ring-1 ring-zinc-200">
              <span className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFCC00] text-zinc-900">
                <m.icon aria-hidden className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <p className="font-semibold leading-tight text-zinc-900">{m.title}</p>
              <p className="mt-1 text-[12.5px] leading-snug text-zinc-600">{m.text}</p>
            </div>
          ))}
        </div>
      </Page>

      {/* 5. operação */}
      <Page n={5} total={total} contact={contact} kicker="Operação" title="Todos os pedidos num quadro só">
        <BoardPreview />
        <div className="mt-8 grid grid-cols-2 gap-6">
          <Point icon={Smartphone} title="Aviso em qualquer tela">
            Pedido novo toca som, aparece na tela e no celular. O app da loja mantém a tela ligada no balcão.
          </Point>
          <Point icon={CheckCircle2} title="Do pedido à entrega">
            Pedido, Fazendo, Entrega e Concluído. Comanda na impressora térmica e histórico de cada etapa.
          </Point>
          <Point icon={Store} title="Site, WhatsApp, balcão e apps">
            Pedidos de todos os canais juntos, com a origem marcada. O do iFood o atendente lança em segundos.
          </Point>
          <Point icon={Users} title="Várias lojas">
            Cada unidade com endereço, horários, bairros e taxas próprios, numa conta só.
          </Point>
        </div>
      </Page>

      {/* 6. entregas */}
      <Page n={6} total={total} contact={contact} kicker="Entregas" title="O motoboy sai sabendo a ordem certa">
        <div className="flex justify-center">
          <RoutePreview />
        </div>
        <ul className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5">
          {[...ROUTE_POINTS, { icon: Users, title: 'O cliente acompanha', text: 'Vê quando o pedido saiu, quantas entregas faltam antes da dele e quando o entregador está a caminho.' }].map((p) => (
            <li key={p.title} className="flex gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFCC00] text-zinc-900">
                <p.icon aria-hidden className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <span>
                <strong className="block text-zinc-900">{p.title}</strong>
                <span className="text-sm leading-snug text-zinc-600">{p.text}</span>
              </span>
            </li>
          ))}
        </ul>
      </Page>

      {/* 7. vender mais */}
      <Page n={7} total={total} contact={contact} kicker="Marketing" title="Ferramentas para vender mais">
        <div className="grid grid-cols-2 gap-6">
          <Point icon={TicketPercent} title="Cupons de desconto">
            Percentual, valor fixo ou frete grátis, com pedido mínimo, validade, limite por cliente e só no primeiro pedido.
          </Point>
          <Point icon={Megaphone} title="Artes prontas">
            Produto em destaque, promoção, cupom e frete grátis com a sua marca, para feed, stories e status do WhatsApp.
          </Point>
          <Point icon={Store} title="Vitrine da cidade">
            Se quiser, a loja aparece no marketplace da plataforma, onde o cliente busca por cidade, loja ou produto.
          </Point>
          <Point icon={Smartphone} title="App sem loja de aplicativos">
            O cliente instala o app no celular direto do site. A loja tem o próprio app de gestão.
          </Point>
          <Point icon={CheckCircle2} title="Relatórios que respondem">
            Faturamento por dia, horários de pico, mais vendidos e quantos pedidos cada cupom trouxe.
          </Point>
          <Point icon={Users} title="Cliente na sua mão">
            Nome e telefone de quem pediu, para chamar de volta com uma promoção no dia mais fraco.
          </Point>
        </div>
      </Page>

      {/* 8. a conta */}
      <Page n={8} total={total} contact={contact} kicker="A conta" title="Quanto sobra no seu bolso">
        {hasCalc ? (
          <>
            <p className="text-lg text-zinc-700">
              Exemplo com os números da sua operação. Não é preciso tirar a loja dos apps: basta levar parte dos pedidos para o seu canal.
            </p>
            <div className="mt-6 overflow-hidden rounded-2xl ring-1 ring-zinc-200">
              {[
                ['Pedidos por mês nos apps', s.orders.toLocaleString('pt-BR')],
                ['Ticket médio', brl(s.ticket, true)],
                ['Comissão do app', `${s.pct}%`],
                ['Comissão paga hoje', `${brl(s.commissionAll)} por mês`],
                [`Pedidos que passam para o seu canal (${s.migrate}%)`, `${s.migratedOrders.toLocaleString('pt-BR')} por mês`],
                ['Comissão que deixa de pagar', `${brl(s.commissionSaved)} por mês`],
                [`Mensalidade ${PLATFORM_NAME}`, s.monthly > 0 ? `− ${brl(s.monthly, s.monthly % 1 !== 0)}` : 'sob consulta'],
              ].map(([k, v], i) => (
                <div key={k} className={`flex justify-between px-5 py-3 text-lg ${i % 2 ? 'bg-white' : 'bg-zinc-50'}`}>
                  <span className="text-zinc-600">{k}</span>
                  <span className="font-semibold text-zinc-900">{v}</span>
                </div>
              ))}
            </div>
            {s.monthly > 0 && (
              <div className="mt-6 grid grid-cols-2 gap-4">
                <div className="rounded-3xl bg-[#FFCC00] p-6">
                  <p className="text-zinc-800">Sobra por mês</p>
                  <p className="text-4xl font-black text-zinc-900">{brl(s.net)}</p>
                </div>
                <div className="rounded-3xl bg-zinc-900 p-6 text-white">
                  <p className="text-white/70">Sobra em 12 meses</p>
                  <p className="text-4xl font-black text-[#FFCC00]">{brl(s.netYear)}</p>
                </div>
              </div>
            )}
            {s.breakEvenOrders > 0 && (
              <p className="mt-5 text-lg text-zinc-700">
                A mensalidade se paga com <strong>{s.breakEvenOrders} pedidos por mês</strong> pelo seu canal.
              </p>
            )}
            <p className="mt-4 text-xs text-zinc-500">Exemplo ilustrativo, com os números informados na proposta. O resultado depende da operação de cada loja.</p>
          </>
        ) : (
          <p className="text-lg text-zinc-600">Preencha pedidos por mês, ticket médio e comissão no kit de vendas para mostrar a conta aqui.</p>
        )}
      </Page>

      {/* 9. investimento */}
      <Page n={9} total={total} contact={contact} kicker="Investimento" title={c.prospect.trim() ? `Proposta para ${c.prospect.trim()}` : 'Investimento'}>
        <div className="grid grid-cols-2 gap-4">
          <div className="rounded-3xl bg-zinc-900 p-7 text-white">
            <p className="text-white/70">Mensalidade</p>
            <p className="mt-1 text-5xl font-black text-[#FFCC00]">{price(c.monthly)}</p>
            {num(c.monthly) > 0 && <p className="mt-1 text-white/70">por mês, sem comissão por pedido</p>}
          </div>
          <div className="rounded-3xl bg-zinc-50 p-7 ring-1 ring-zinc-200">
            <p className="text-zinc-600">Implantação</p>
            <p className="mt-1 text-5xl font-black text-zinc-900">{num(c.setup) > 0 ? price(c.setup) : c.setup.trim() ? 'Sob consulta' : 'Grátis'}</p>
            <p className="mt-1 text-zinc-600">configuração da marca, lojas e cardápio</p>
          </div>
        </div>
        {num(c.trialDays) > 0 && (
          <p className="mt-6 rounded-2xl bg-[#FFCC00] px-6 py-4 text-xl font-bold text-zinc-900">Teste grátis por {num(c.trialDays)} dias, sem compromisso.</p>
        )}
        {includes.length > 0 && (
          <>
            <h3 className="mt-8 text-xl font-bold text-zinc-900">O que está incluído</h3>
            <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-[15px] text-zinc-800">
              {includes.map((t) => (
                <Bullet key={t}>{t}</Bullet>
              ))}
            </ul>
          </>
        )}
        {num(c.validityDays) > 0 && <p className="mt-8 text-sm text-zinc-500">Proposta válida por {num(c.validityDays)} dias a partir de {today}.</p>}
      </Page>

      {/* 10. como começar */}
      <Page n={10} total={total} contact={contact} tone="dark" kicker="Próximo passo" title="Vamos montar o seu delivery">
        <ol className="grid grid-cols-3 gap-5">
          {STEPS.map((st, i) => (
            <li key={st.title} className="rounded-2xl bg-white/5 p-5 ring-1 ring-white/10">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFCC00] text-lg font-black text-zinc-900">{i + 1}</span>
              <p className="mt-3 text-lg font-semibold text-white">{st.title}</p>
              <p className="mt-1 text-sm text-white/70">{st.text}</p>
            </li>
          ))}
        </ol>
        <div className="mt-12 flex items-center gap-8 rounded-3xl bg-[#FFCC00] p-8 text-zinc-900">
          {qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="" className="h-40 w-40 shrink-0 rounded-2xl bg-white p-2" />
          )}
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide">Fale com a gente</p>
            <p className="mt-1 text-4xl font-black">{c.sellerName.trim() || PLATFORM_NAME}</p>
            {c.sellerWhatsapp.trim() && <p className="mt-2 text-2xl font-bold">WhatsApp {c.sellerWhatsapp.trim()}</p>}
            {c.sellerEmail.trim() && <p className="text-lg">{c.sellerEmail.trim()}</p>}
            {c.sellerInstagram.trim() && <p className="text-lg">Instagram {c.sellerInstagram.trim()}</p>}
            {qr && <p className="mt-2 text-sm">Aponte a câmera para o QR e fale com a gente no WhatsApp.</p>}
          </div>
        </div>
      </Page>
    </div>
  );
}

function Page({
  n,
  total,
  contact,
  kicker,
  title,
  tone = 'light',
  plain = false,
  children,
}: {
  n: number;
  total: number;
  contact: string;
  kicker?: string;
  title?: string;
  tone?: 'light' | 'brand' | 'dark';
  plain?: boolean;
  children: ReactNode;
}) {
  const bg = tone === 'brand' ? 'bg-[#FFCC00]' : tone === 'dark' ? 'bg-zinc-900' : 'bg-white';
  return (
    <section className={`sales-page relative flex h-[297mm] w-[210mm] shrink-0 flex-col overflow-hidden p-[16mm] shadow-xl print:shadow-none ${bg}`}>
      {!plain && (
        <header className="mb-8 flex items-center justify-between">
          <OxeLogo size="sm" className={tone === 'dark' ? '' : 'bg-zinc-900 !text-[#FFCC00]'} />
          {kicker && <span className={`text-xs font-bold uppercase tracking-[0.2em] ${tone === 'dark' ? 'text-[#FFCC00]' : 'text-amber-700'}`}>{kicker}</span>}
        </header>
      )}
      {title && <h2 className={`mb-6 text-4xl font-black leading-tight tracking-tight ${tone === 'dark' ? 'text-white' : 'text-zinc-900'}`}>{title}</h2>}
      <div className="flex-1">{children}</div>
      {!plain && (
        <footer className={`mt-6 flex justify-between border-t pt-3 text-xs ${tone === 'dark' ? 'border-white/10 text-white/50' : 'border-zinc-200 text-zinc-400'}`}>
          <span>{contact || PLATFORM_NAME}</span>
          <span>
            {n}/{total}
          </span>
        </footer>
      )}
    </section>
  );
}

function Point({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFCC00] text-zinc-900">
        <Icon aria-hidden className="h-5 w-5" strokeWidth={1.75} />
      </span>
      <div>
        <p className="text-lg font-bold text-zinc-900">{title}</p>
        <p className="mt-1 text-[15px] leading-snug text-zinc-600">{children}</p>
      </div>
    </div>
  );
}

function Bullet({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <CheckCircle2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" strokeWidth={2} />
      <span>{children}</span>
    </li>
  );
}
