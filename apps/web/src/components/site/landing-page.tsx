import type { Metadata } from 'next';
import Link from 'next/link';
import { LANDINGS, type Landing, type LandingSlug } from '@/lib/landings';
import { PLATFORM_NAME } from '@/lib/platform';
import { listedStores, pageMeta, SITE_URL } from '@/lib/seo';
import { JsonLd } from './json-ld';
import { SalesWhatsApp } from './sales';
import { SignupRequestForm } from './signup-request-form';
import { SiteShell } from './site-shell';

export const landingMeta = (slug: LandingSlug): Metadata => ({
  ...pageMeta(`/para-empresas/${slug}`, `${LANDINGS[slug].title} | ${PLATFORM_NAME}`, LANDINGS[slug].description),
  icons: { icon: '/oxe-icon.svg' },
});

/** Página de um tipo de negócio ou de uma cidade. */
export function LandingPage({ slug }: { slug: LandingSlug }) {
  const p: Landing = LANDINGS[slug];
  const others = (Object.keys(LANDINGS) as LandingSlug[]).filter((s) => s !== slug);
  return (
    <SiteShell>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Para empresas', item: `${SITE_URL}/para-empresas` },
            { '@type': 'ListItem', position: 2, name: p.label, item: `${SITE_URL}/para-empresas/${slug}` },
          ],
        }}
      />
      <section className="bg-yellow-50">
        <div className="mx-auto flex max-w-4xl flex-col gap-5 px-4 py-10 sm:py-16">
          <Link href="/para-empresas" className="w-fit text-sm font-medium text-zinc-700 underline underline-offset-2">
            Para empresas
          </Link>
          <h1 className="text-[2rem] font-bold leading-tight tracking-tight sm:text-5xl">{p.h1}</h1>
          <p className="max-w-2xl text-lg text-zinc-700">{p.intro}</p>
          <div className="flex flex-wrap gap-3">
            <SalesWhatsApp />
            <Link href="#solicitar" className="rounded-xl bg-brand px-6 py-3 font-semibold text-brand-contrast shadow-sm hover:brightness-95">
              Quero na minha loja
            </Link>
            <Link href="/para-empresas" className="rounded-xl bg-white px-6 py-3 font-semibold text-zinc-800 ring-1 ring-zinc-300 hover:bg-zinc-50">
              Ver tudo o que faz
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-4 py-12 sm:py-16">
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">No dia a dia</h2>
        <dl className="mt-6 divide-y divide-zinc-200 border-y border-zinc-200">
          {p.points.map((x) => (
            <div key={x.title} className="grid gap-1 py-5 sm:grid-cols-[1fr_1.6fr] sm:gap-8">
              <dt className="text-lg font-semibold">{x.title}</dt>
              <dd className="text-zinc-700">{x.text}</dd>
            </div>
          ))}
        </dl>
      </section>

      {p.city && <CityStores city={p.city.name} state={p.city.state} />}

      <section className="bg-zinc-50 py-12 sm:py-16">
        <div className="mx-auto max-w-4xl px-4">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Perguntas comuns</h2>
          <div className="mt-6 flex flex-col gap-6">
            {p.faq.map((f) => (
              <div key={f.q}>
                <h3 className="text-lg font-semibold">{f.q}</h3>
                <p className="mt-1 text-zinc-700">{f.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="solicitar" className="scroll-mt-16 py-12 sm:py-16">
        <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Quer ver com o seu cardápio?</h2>
            <p className="mt-2 text-zinc-700">Conte sobre a sua loja, e a nossa equipe fala com você.</p>
          </div>
          <SignupRequestForm />
        </div>
      </section>

      <nav aria-label="Outras páginas para empresas" className="border-t border-zinc-200">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-6">
          <span className="font-semibold">Veja também:</span>
          {others.map((s) => (
            <Link key={s} href={`/para-empresas/${s}`} className="py-2 text-zinc-800 underline underline-offset-2">
              {LANDINGS[s].label}
            </Link>
          ))}
        </div>
      </nav>
    </SiteShell>
  );
}

/** Lojas da cidade que escolheram aparecer na vitrine. */
async function CityStores({ city, state }: { city: string; state: string }) {
  const stores = (await listedStores()).filter((s) => s.city === city && s.state === state);
  if (!stores.length) return null;
  return (
    <section className="mx-auto max-w-4xl px-4 pb-12 sm:pb-16">
      <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Cardápios de {city} na Oxe</h2>
      <ul className="mt-4 flex flex-wrap gap-3">
        {stores.map((s) => (
          <li key={s.path}>
            <Link href={s.path} className="flex min-h-11 items-center rounded-xl px-4 font-medium ring-1 ring-zinc-300 hover:bg-zinc-50">
              {s.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
