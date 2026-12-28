import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Deck } from '@/components/presentation/deck';
import { PRESENTATIONS } from '@/lib/presentations';

const inter = localFont({
  src: [
    { path: '../../../../public/fonts/inter-latin-400-normal.woff', weight: '400' },
    { path: '../../../../public/fonts/inter-latin-700-normal.woff', weight: '700' },
    { path: '../../../../public/fonts/inter-latin-900-normal.woff', weight: '900' },
  ],
});

type Props = PageProps<'/apresentacao/[slug]'>;

export const metadata: Metadata = { title: 'Apresentação', robots: { index: false, follow: false } };

async function Content({ params }: { params: Props['params'] }) {
  const { slug } = await params;
  if (!Object.hasOwn(PRESENTATIONS, slug)) notFound();
  return <Deck p={PRESENTATIONS[slug]} />;
}

/** Tela cheia para mostrar a uma loja: o cardápio de hoje x a loja já montada aqui. */
export default function Page({ params }: Props) {
  return (
    <div className={inter.className}>
      <Suspense fallback={<div className="h-dvh bg-zinc-950" />}>
        <Content params={params} />
      </Suspense>
    </div>
  );
}
