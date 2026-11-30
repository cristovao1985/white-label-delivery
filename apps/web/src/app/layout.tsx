import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Painel do lojista',
  description: 'Gestão de lojas, cardápio e pedidos',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="pt-BR" className="h-full antialiased">
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
