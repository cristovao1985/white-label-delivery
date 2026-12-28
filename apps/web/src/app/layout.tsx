import type { Metadata, Viewport } from 'next';
import './globals.css';
import { EARLY_INSTALL_SCRIPT } from '@/lib/pwa';

export const metadata: Metadata = {
  title: 'Painel do lojista',
  description: 'Gestão de lojas, cardápio e pedidos',
};

/** o site é claro: sem isto, o celular em modo escuro inverte as cores por conta própria e estraga o cardápio */
export const viewport: Viewport = { colorScheme: 'only light' };

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="pt-BR" className="h-full antialiased">
      <body className="flex min-h-full flex-col font-sans">
        {/* antes do resto da página: o navegador pode liberar a instalação antes de o site terminar de carregar */}
        <script dangerouslySetInnerHTML={{ __html: EARLY_INSTALL_SCRIPT }} />
        {children}
      </body>
    </html>
  );
}
