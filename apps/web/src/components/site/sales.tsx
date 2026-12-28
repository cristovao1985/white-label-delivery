import { Building2, Clock, MessageCircle, Plus, Rocket, type LucideIcon } from 'lucide-react';
import { COMPANY } from '@/lib/company';
import { PLATFORM_NAME } from '@/lib/platform';
import { whatsappLink } from '@/lib/whatsapp';

export const salesLink = whatsappLink(COMPANY.whatsapp, `Olá! Tenho uma loja e quero conhecer a ${PLATFORM_NAME}.`);

/** Botão que abre a conversa com a equipe (não aparece sem o WhatsApp em lib/company). */
export function SalesWhatsApp({ children = 'Falar no WhatsApp', className = '' }: { children?: string; className?: string }) {
  if (!salesLink) return null;
  return (
    <a href={salesLink} target="_blank" rel="noreferrer" className={`inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 py-3 font-semibold text-white shadow-sm hover:bg-emerald-800 ${className}`}>
      <MessageCircle aria-hidden className="h-5 w-5" /> {children}
    </a>
  );
}

/** Prazo, atendimento e quem está por trás: só o que estiver preenchido. */
export function TrustFacts() {
  const facts: { icon: LucideIcon; title: string; text: string }[] = [
    { icon: Rocket, title: 'Loja no ar', text: COMPANY.setupTime && `Prazo de ${COMPANY.setupTime} depois de recebermos o cardápio` },
    { icon: Clock, title: 'Atendimento', text: COMPANY.supportHours },
    { icon: Building2, title: COMPANY.legalName, text: COMPANY.legalName && [COMPANY.cnpj && `CNPJ ${COMPANY.cnpj}`, COMPANY.city].filter(Boolean).join(' · ') },
  ].filter((f) => f.text);
  if (!facts.length) return null;
  return (
    <ul className="mt-10 grid gap-4 border-t border-zinc-200 pt-8 sm:grid-cols-3">
      {facts.map((f) => (
        <li key={f.title} className="flex gap-3">
          <f.icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <span>
            <strong className="block">{f.title}</strong>
            <span className="text-sm text-zinc-600">{f.text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Lojas de verdade, com nome e frase do dono. Sem nenhuma autorizada, a seção não existe. */
export function Clients() {
  if (!COMPANY.clients.length) return null;
  return (
    <section id="clientes" className="scroll-mt-16 py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-4">
        <h2 className="text-3xl font-bold tracking-tight">Quem já usa</h2>
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          {COMPANY.clients.map((c) => (
            <figure key={c.store} className="flex flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-zinc-200">
              {c.photo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.photo} alt={`Loja ${c.store}`} loading="lazy" className="aspect-[16/9] w-full object-cover" />
              )}
              <div className="flex flex-1 flex-col gap-3 p-5">
                {c.result && <p className="text-xl font-bold">{c.result}</p>}
                <blockquote className="text-zinc-700">“{c.quote}”</blockquote>
                <figcaption className="mt-auto text-sm text-zinc-600">
                  <strong className="text-zinc-900">{c.person}</strong>, {c.store} · {c.city}
                  {c.menuUrl && (
                    <a href={c.menuUrl} target="_blank" rel="noreferrer" className="mt-2 block font-medium text-zinc-900 underline">
                      Ver o cardápio
                    </a>
                  )}
                </figcaption>
              </div>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

const SWITCHES = [
  { from: 'Comissão em cada pedido', to: 'Pedido no seu link, sem comissão', gain: 'O valor da venda fica com você' },
  { from: 'Sua loja aparece ao lado dos concorrentes', to: 'Um link só seu, com o seu logo e as suas cores', gain: 'O cliente abre e vê só a sua loja' },
  { from: 'O cliente é do aplicativo', to: 'Nome, telefone e histórico ficam com você', gain: 'Cupons e pontos para ele voltar a pedir' },
  { from: 'Mais uma tela para acompanhar', to: 'Link, WhatsApp, telefone e balcão no mesmo quadro', gain: 'Menos pedido esquecido na correria' },
];

/** Outros aplicativos x Oxe, e o que a loja ganha com a troca. Só o que vale para apps de entrega com comissão. */
export function Switches() {
  return (
    <section id="o-que-muda" className="scroll-mt-16 py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-4">
        <h2 className="text-3xl font-bold tracking-tight">O que muda na sua loja</h2>
        <div aria-hidden className="mt-8 hidden grid-cols-3 gap-8 px-5 pb-3 text-sm font-semibold text-zinc-600 md:grid">
          <span>Outros aplicativos</span>
          <span>Na {PLATFORM_NAME}</span>
          <span>E ainda ganha</span>
        </div>
        <ul className="mt-8 flex flex-col gap-4 md:mt-0 md:gap-3">
          {SWITCHES.map((s) => (
            <li key={s.to} className="grid gap-3 rounded-2xl p-5 ring-1 ring-zinc-200 md:grid-cols-3 md:items-center md:gap-8">
              <p className="text-zinc-600">
                <span className="block text-xs font-semibold text-zinc-600 md:sr-only">Outros aplicativos</span>
                {s.from}
              </p>
              <p className="text-lg font-semibold leading-snug">
                <span className="block text-xs text-zinc-600 md:sr-only">Na {PLATFORM_NAME}</span>
                {s.to}
              </p>
              <p className="flex gap-2 rounded-xl bg-yellow-50 p-3 text-zinc-800">
                <Plus aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <span>
                  <span className="sr-only">E ainda ganha: </span>
                  {s.gain}
                </span>
              </p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-zinc-600">Comparação com aplicativos de entrega que cobram comissão e reúnem várias lojas. As condições mudam de um para outro.</p>
      </div>
    </section>
  );
}
