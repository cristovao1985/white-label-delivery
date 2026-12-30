import type { Metadata } from 'next';
import { BackHomeLinks, OxeNotice } from '@/components/site/oxe-notice';

export const metadata: Metadata = { title: 'Página não encontrada' };

export default function NotFound() {
  return (
    <OxeNotice title="Não encontramos esta página" text="O endereço pode estar errado, ou a página mudou de lugar.">
      <BackHomeLinks />
    </OxeNotice>
  );
}
