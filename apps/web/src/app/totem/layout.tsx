import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

// Totem: tela do aparelho, renderizada no navegador (o acesso fica no localStorage)
export const instant = false;

// app instalável do totem (tela cheia, ícone preto como o do lojista)
export const metadata: Metadata = {
  title: 'Totem',
  manifest: '/totem.webmanifest',
  appleWebApp: { capable: true, title: 'Totem', statusBarStyle: 'black-translucent' },
  icons: { icon: '/oxe-icon.svg', apple: '/app-icons/totem-apple-touch-icon.png' },
};

export const viewport: Viewport = { themeColor: '#111111' };

export default function TotemLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* arrastar para baixo não recarrega a página, e arrastar para o lado não volta */}
      <style>{'html,body{overscroll-behavior:none}'}</style>
      {children}
    </>
  );
}
