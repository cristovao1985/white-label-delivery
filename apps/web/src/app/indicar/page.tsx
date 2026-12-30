import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { SiteShell } from '@/components/site/site-shell';
import { SuggestStoreForm } from '@/components/site/suggest-store-form';
import { PLATFORM_NAME } from '@/lib/platform';
import { pageMeta } from '@/lib/seo';

export const metadata: Metadata = pageMeta('/indicar', `Indique uma loja para a ${PLATFORM_NAME}`, 'Sua loja preferida ainda não está aqui? Conte para a gente o nome e a cidade, e vamos tentar trazer.');

export default function SuggestPage() {
  return (
    <SiteShell>
      <main className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
        <h1 className="text-balance text-3xl font-bold">Qual loja está faltando aqui?</h1>
        <p className="mt-2 text-zinc-600">Conte para a gente, e vamos tentar trazer para a {PLATFORM_NAME}. Leva menos de um minuto.</p>
        <div className="mt-6">
          <Suspense>
            <SuggestStoreForm />
          </Suspense>
        </div>
        <p className="mt-6 text-center text-sm text-zinc-600 app:hidden">
          A loja é sua?{' '}
          <Link href="/para-empresas#solicitar" className="font-medium text-zinc-900 underline">
            Peça acesso aqui
          </Link>
        </p>
      </main>
    </SiteShell>
  );
}
