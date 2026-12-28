import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { WAITER_APP_NAME } from '@/lib/waiter-app';

// tudo no navegador (o login fica no aparelho): fora da validação de navegação instantânea do Next
export const instant = false;

export const metadata: Metadata = {
  title: WAITER_APP_NAME,
  manifest: '/garcom.webmanifest',
  robots: { index: false },
  appleWebApp: { capable: true, title: WAITER_APP_NAME, statusBarStyle: 'default' },
  icons: { icon: '/garcom-icon.svg', apple: '/app-icons/garcom-apple-touch-icon.png' },
};

export const viewport: Viewport = { themeColor: '#FFFFFF', colorScheme: 'only light' };

export default function WaiterAppLayout({ children }: { children: ReactNode }) {
  return children;
}
