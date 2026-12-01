'use client';

import Link from 'next/link';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { LifeBuoy, Search, X } from 'lucide-react';
import { HELP_FAQ, HELP_SECTIONS, type HelpTopic } from '@/components/help/help-content';

/** "Pizza à moda" -> "pizza a moda": busca sem acento e sem diferenciar maiúscula. */
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\*\*/g, '')
    .toLowerCase();

const topicText = (t: HelpTopic) => [t.title, ...(t.steps ?? []), ...(t.items ?? []), t.tip ?? ''].join(' ');

/** **negrito** e destaque dos termos buscados. */
function Rich({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {text.split('**').map((part, i) => {
        const content = <Highlight text={part} terms={terms} />;
        return i % 2 ? (
          <strong key={i} className="font-semibold text-zinc-900">
            {content}
          </strong>
        ) : (
          <Fragment key={i}>{content}</Fragment>
        );
      })}
    </>
  );
}

function Highlight({ text, terms }: { text: string; terms: string[] }): ReactNode {
  if (!terms.length) return text;
  // acha os trechos no texto sem acento, marca no texto original (mesmo tamanho após remover acentos combinantes)
  const plain = norm(text);
  if (plain.length !== text.length) return text;
  const marks: [number, number][] = [];
  for (const t of terms) {
    let from = 0;
    for (let i = plain.indexOf(t, from); i !== -1; i = plain.indexOf(t, from)) {
      marks.push([i, i + t.length]);
      from = i + t.length;
    }
  }
  if (!marks.length) return text;
  marks.sort((a, b) => a[0] - b[0]);
  const out: ReactNode[] = [];
  let pos = 0;
  for (const [a, b] of marks) {
    if (a < pos) continue;
    out.push(text.slice(pos, a), <mark key={a} className="rounded bg-yellow-200 px-0.5 text-inherit">{text.slice(a, b)}</mark>);
    pos = b;
  }
  out.push(text.slice(pos));
  return out;
}

export default function HelpPage() {
  const [query, setQuery] = useState('');
  const terms = useMemo(() => norm(query).split(/\s+/).filter((t) => t.length > 1), [query]);
  const matches = (text: string) => terms.every((t) => norm(text).includes(t));

  const sections = useMemo(
    () =>
      HELP_SECTIONS.map((s) => {
        if (!terms.length) return { ...s, shown: s.topics };
        // seção encontrada pelo nome mostra tudo; senão, só os tópicos que batem
        const whole = terms.every((t) => norm(`${s.title} ${s.intro}`).includes(t));
        return { ...s, shown: whole ? s.topics : s.topics.filter((t) => terms.every((x) => norm(`${s.title} ${topicText(t)}`).includes(x))) };
      }).filter((s) => s.shown.length),
    [terms],
  );
  const faq = HELP_FAQ.filter((f) => !terms.length || matches(`${f.q} ${f.a}`));
  const found = sections.reduce((n, s) => n + s.shown.length, 0) + faq.length;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <header>
        <h1 className="text-2xl font-bold">Ajuda</h1>
        <p className="text-sm text-zinc-500">Como usar cada tela do painel, do primeiro acesso à rota do motoboy.</p>
      </header>

      <div className="sticky top-14 z-20 -mx-1 bg-zinc-50/95 px-1 py-2 backdrop-blur md:top-0">
        <label className="relative block">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar: imprimir rota, cupom, meio a meio, senha…"
            aria-label="Pesquisar na ajuda"
            className="w-full rounded-xl border border-zinc-300 bg-white py-3 pl-10 pr-10 text-base shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            autoFocus
          />
          {query && (
            <button onClick={() => setQuery('')} aria-label="Limpar pesquisa" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-400 hover:text-zinc-700">
              <X className="h-4 w-4" />
            </button>
          )}
        </label>
        {terms.length > 0 && (
          <p className="mt-2 text-xs text-zinc-500">{found ? `${found} ${found === 1 ? 'resultado' : 'resultados'} para "${query.trim()}"` : ''}</p>
        )}
      </div>

      {!terms.length && (
        <nav aria-label="Assuntos" className="grid gap-2 sm:grid-cols-2">
          {HELP_SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2.5 text-sm font-medium text-zinc-800 ring-1 ring-zinc-200 hover:ring-zinc-400">
              <s.icon aria-hidden className="h-4 w-4 shrink-0 text-zinc-600" strokeWidth={1.75} />
              {s.title}
            </a>
          ))}
        </nav>
      )}

      {terms.length > 0 && !found && (
        <div className="rounded-2xl bg-white p-8 text-center ring-1 ring-zinc-200">
          <p className="font-medium">Nada encontrado para &quot;{query.trim()}&quot;.</p>
          <p className="mt-1 text-sm text-zinc-500">Tente outra palavra (ex.: entregador, horário, taxa) ou fale com o suporte.</p>
        </div>
      )}

      {sections.map((s) => (
        <section key={s.id} id={s.id} className="scroll-mt-28 rounded-2xl bg-white p-5 ring-1 ring-zinc-200 sm:p-6">
          <header className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-contrast">
              <s.icon aria-hidden className="h-5 w-5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-bold">
                <Highlight text={s.title} terms={terms} />
              </h2>
              {s.where && <p className="text-sm text-zinc-500">{s.where}</p>}
            </div>
            {s.href && (
              <Link href={s.href} className="shrink-0 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50">
                Abrir
              </Link>
            )}
          </header>
          <p className="mt-3 text-zinc-700">
            <Highlight text={s.intro} terms={terms} />
          </p>
          <div className="mt-5 flex flex-col gap-6">
            {s.shown.map((t) => (
              <div key={t.title}>
                <h3 className="font-semibold text-zinc-900">
                  <Highlight text={t.title} terms={terms} />
                </h3>
                {t.steps && (
                  <ol className="mt-2 flex flex-col gap-2">
                    {t.steps.map((step, i) => (
                      <li key={i} className="flex gap-3 text-zinc-700">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white">{i + 1}</span>
                        <span>
                          <Rich text={step} terms={terms} />
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                {t.items && (
                  <ul className="mt-2 flex flex-col gap-2">
                    {t.items.map((item, i) => (
                      <li key={i} className="flex gap-3 text-zinc-700">
                        <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-400" />
                        <span>
                          <Rich text={item} terms={terms} />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {t.tip && (
                  <p className="mt-3 rounded-xl bg-yellow-50 px-4 py-3 text-sm text-zinc-800 ring-1 ring-yellow-200">
                    💡 <Rich text={t.tip} terms={terms} />
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}

      {faq.length > 0 && (
        <section id="duvidas" className="scroll-mt-28">
          <header className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-contrast">
              <LifeBuoy aria-hidden className="h-5 w-5" strokeWidth={1.75} />
            </span>
            <h2 className="text-xl font-bold">Dúvidas comuns</h2>
          </header>
          <div className="mt-4 divide-y divide-zinc-200 rounded-2xl bg-white ring-1 ring-zinc-200">
            {faq.map((f) => (
              <details key={f.q} open={terms.length > 0} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  <Highlight text={f.q} terms={terms} />
                  <span className="text-xl text-zinc-400 transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-zinc-600">
                  <Highlight text={f.a} terms={terms} />
                </p>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
