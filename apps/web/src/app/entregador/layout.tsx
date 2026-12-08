import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { COURIER_APP_NAME } from '@/lib/courier-app';

// app instalável do entregador (fundo branco, texto preto)
export const metadata: Metadata = {
  title: COURIER_APP_NAME,
  manifest: '/entregador.webmanifest',
  appleWebApp: { capable: true, title: COURIER_APP_NAME, statusBarStyle: 'default' },
  icons: { icon: '/entregador-icon.svg', apple: '/app-icons/entregador-apple-touch-icon.png' },
};

export const viewport: Viewport = { themeColor: '#FFFFFF' };

export default function CourierAppLayout({ children }: { children: ReactNode }) {
  return children;
}
