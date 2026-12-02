'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { ArrowLeft, Copy, FileDown, ImageIcon, MessageCircle, Presentation } from 'lucide-react';
import { SalesDeck } from '@/components/sales/sales-deck';
import { SalesImages } from '@/components/sales/sales-images';
import { OxeLogo } from '@/components/site/oxe-logo';
import { PLATFORM_NAME, platformAuth, platformStyle } from '@/lib/platform';
import { pitchMessage, salesStore, savings, brl, whatsappDigits, type SalesConfig } from '@/lib/sales';

/**
 * Kit de vendas (só super admin): proposta/apresentação em PDF, imagens para redes e mensagem de abordagem.
 * Os dados ficam salvos neste navegador.
 */
const noop = () => () => {};

export default function SalesPage() {
  const router = useRouter();
  useEffect(() => {
    if (!platformAuth.token) router.replace('/plataforma/entrar');
  }, [router]);
  // os dados ficam no navegador: só monta depois de abrir nele (evita diferença com o servidor)
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  return mounted ? <SalesKit /> : null;
}

function SalesKit() {
  const [c, setC] = useState<SalesConfig>(() => salesStore.load());
  const [tab, setTab] = useState<'deck' | 'images'>('deck');
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // salva a cada mudança
  useEffect(() => salesStore.save(c), [c]);

  // QR do WhatsApp do vendedor (última página do PDF)
  useEffect(() => {
    const d = whatsappDigits(c.sellerWhatsapp);
    if (!d) return;
    let alive = true;
    QRCode.toDataURL(`https://wa.me/${d}`, { margin: 1, width: 320 }).then((u) => alive && setQr(u));
    return () => {
      alive = false;
    };
  }, [c.sellerWhatsapp]);

  const set = (k: keyof SalesConfig) => (e: { target: { value: string } }) => setC((x) => ({ ...x, [k]: e.target.value }));
  const message = pitchMessage(c);
  const prospectWa = whatsappDigits(c.prospectWhatsapp);
  const s = savings(c);

  function downloadPdf() {
    // o nome sugerido do arquivo vem do título da página
    const prev = document.title;
    document.title = `${PLATFORM_NAME} - ${c.prospect.trim() ? `Proposta ${c.prospect.trim()}` : 'Apresentação'}`;
    window.print();
    setTimeout(() => (document.title = prev), 500);
  }

  return (
    <div className="min-h-dvh bg-zinc-100 print:bg-white" style={platformStyle}>
      {/* impressão: só as páginas da apresentação, em A4, com as cores */}
      <style>{`@media print { @page { size: A4; margin: 0 } html, body { background: #fff } * { -webkit-print-color-adjust: exact; print-color-adjust: exact } .sales-page { break-after: page } }`}</style>

      <header className="border-b border-zinc-200 bg-zinc-900 text-white print:hidden">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4">
          <OxeLogo size="sm" />
          <span className="rounded bg-white/10 px-2 py-0.5 text-xs">Plataforma</span>
          <Link href="/plataforma" className="ml-2 flex items-center gap-1 text-sm text-white/70 hover:text-white">
            <ArrowLeft className="h-4 w-4" /> Voltar
          </Link>
          <span className="ml-auto text-sm font-semibold">Kit de vendas</span>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 lg:grid-cols-[380px_1fr] print:block print:p-0">
        {/* ---------------------------------------------------- formulário */}
        <aside className="flex flex-col gap-4 print:hidden lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
          <Box title="Para quem é">
            <Input label="Empresa" value={c.prospect} onChange={set('prospect')} placeholder="ex.: Pizzaria do Zé (vazio = apresentação geral)" />
            <Input label="Nome do contato" value={c.prospectContact} onChange={set('prospectContact')} placeholder="ex.: José" />
            <Input label="WhatsApp do contato" value={c.prospectWhatsapp} onChange={set('prospectWhatsapp')} placeholder="(87) 99999-0000" inputMode="tel" />
            <Input label="Cidade" value={c.city} onChange={set('city')} placeholder="ex.: Arcoverde/PE" />
          </Box>
          <Box title="Investimento" hint="Vazio = sob consulta. Implantação vazia sai como grátis.">
            <div className="grid grid-cols-2 gap-3">
              <Input label="Mensalidade (R$)" value={c.monthly} onChange={set('monthly')} inputMode="decimal" placeholder="ex.: 149" />
              <Input label="Implantação (R$)" value={c.setup} onChange={set('setup')} inputMode="decimal" placeholder="ex.: 0" />
              <Input label="Teste grátis (dias)" value={c.trialDays} onChange={set('trialDays')} inputMode="numeric" />
              <Input label="Validade (dias)" value={c.validityDays} onChange={set('validityDays')} inputMode="numeric" />
            </div>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-zinc-700">O que está incluído (um por linha)</span>
              <textarea value={c.includes} onChange={set('includes')} rows={6} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
            </label>
          </Box>
          <Box title="Conta de economia" hint="Números da loja (pergunte na conversa). Viram a página 'A conta' e a imagem 'Sem comissão'.">
            <div className="grid grid-cols-2 gap-3">
              <Input label="Pedidos/mês nos apps" value={c.ordersPerMonth} onChange={set('ordersPerMonth')} inputMode="numeric" />
              <Input label="Ticket médio (R$)" value={c.avgTicket} onChange={set('avgTicket')} inputMode="decimal" />
              <Input label="Comissão do app (%)" value={c.commissionPct} onChange={set('commissionPct')} inputMode="decimal" />
              <Input label="Vão para o canal próprio (%)" value={c.migratePct} onChange={set('migratePct')} inputMode="numeric" />
            </div>
            {s.orders > 0 && s.ticket > 0 && s.pct > 0 && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                Deixa de pagar <strong>{brl(s.commissionSaved)}/mês</strong> em comissão
                {s.monthly > 0 && (
                  <>
                    {' '}
                    · sobra <strong>{brl(s.net)}/mês</strong>
                  </>
                )}
                .
              </p>
            )}
          </Box>
          <Box title="Seu contato" hint="Aparece no rodapé, na última página (com QR do WhatsApp) e nas imagens.">
            <Input label="Nome" value={c.sellerName} onChange={set('sellerName')} placeholder="ex.: Cristóvão · Oxe Delivery" />
            <Input label="WhatsApp" value={c.sellerWhatsapp} onChange={set('sellerWhatsapp')} placeholder="(87) 99999-0000" inputMode="tel" />
            <Input label="E-mail" value={c.sellerEmail} onChange={set('sellerEmail')} placeholder="contato@oxedelivery.com" />
            <Input label="Instagram" value={c.sellerInstagram} onChange={set('sellerInstagram')} placeholder="@oxedelivery" />
          </Box>
        </aside>

        {/* ------------------------------------------------------ material */}
        <main className="flex min-w-0 flex-col gap-4 print:block">
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {(
              [
                ['deck', 'Apresentação (PDF)', Presentation],
                ['images', 'Imagens para redes', ImageIcon],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium ${tab === id ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-200'}`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>

          {/* mensagem de abordagem */}
          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200 print:hidden">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">Mensagem de abordagem</h2>
              <span className="text-xs text-zinc-500">Mande junto com o PDF ou as imagens.</span>
              <div className="ml-auto flex gap-2">
                <button
                  onClick={() => navigator.clipboard.writeText(message).then(() => setCopied(true))}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50"
                >
                  <Copy className="h-4 w-4" />
                  {copied ? 'Copiada!' : 'Copiar'}
                </button>
                {prospectWa && (
                  <a
                    href={`https://wa.me/${prospectWa}?text=${encodeURIComponent(message)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-4 w-4" /> Abrir no WhatsApp
                  </a>
                )}
              </div>
            </div>
            <pre className="whitespace-pre-wrap rounded-xl bg-zinc-50 p-3 font-sans text-sm text-zinc-800">{message}</pre>
          </section>

          {tab === 'deck' ? (
            <>
              <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200 print:hidden">
                <button onClick={downloadPdf} className="flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 font-semibold text-brand-contrast hover:brightness-95">
                  <FileDown className="h-5 w-5" /> Baixar PDF
                </button>
                <p className="text-sm text-zinc-600">
                  Na janela que abrir, escolha <strong>Salvar como PDF</strong>. No Chrome, deixe <strong>Gráficos de plano de fundo</strong> marcado em Mais
                  definições.
                </p>
              </div>
              <div className="overflow-x-auto pb-4 print:overflow-visible print:pb-0">
                <SalesDeck c={c} qr={qr} />
              </div>
            </>
          ) : (
            <div className="print:hidden">
              <SalesImages c={c} />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function Box({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {hint && <p className="text-xs text-zinc-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Input({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      <span className="font-medium text-zinc-700">{label}</span>
      <input {...props} className="min-w-0 rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-brand" />
    </label>
  );
}
