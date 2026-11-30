'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { auth } from '@/lib/api';

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    router.replace(auth.token ? '/painel/pedidos' : '/entrar');
  }, [router]);
  return null;
}
