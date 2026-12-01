import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PLATFORM_NAME } from '@/lib/platform';

export const metadata: Metadata = {
  title: `${PLATFORM_NAME} · Plataforma`,
  icons: { icon: '/oxe-icon.svg' },
};

export default function PlatformLayout({ children }: { children: ReactNode }) {
  return children;
}
