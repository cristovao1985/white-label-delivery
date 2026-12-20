import type { Metadata } from 'next';
import { TvPage } from '@/components/tv/tv-screen';

// o acesso da TV fica no navegador dela
export const instant = false;
export const metadata: Metadata = { title: 'Oxe TV' };

export default function Page() {
  return <TvPage />;
}
