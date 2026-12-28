import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { PLATFORM_NAME } from '@/lib/platform';
import { PLATFORM_APP_NAME } from '@/lib/platform-app';

export const metadata: Metadata = {
  title: `${PLATFORM_NAME} · Plataforma`,
  manifest: '/plataforma.webmanifest',
  robots: { index: false },
  appleWebApp: { capable: true, title: PLATFORM_APP_NAME, statusBarStyle: 'black' },
  icons: { icon: '/admin-icon.svg', apple: '/app-icons/admin-apple-touch-icon.png' },
};

export const viewport: Viewport = { themeColor: '#18181B', viewportFit: 'cover' };

export default function PlatformLayout({ children }: { children: ReactNode }) {
  return children;
}
