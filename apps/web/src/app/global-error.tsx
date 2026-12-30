'use client';

import { useEffect } from 'react';
import './globals.css';
import { ErrorNotice } from '@/components/site/oxe-notice';

/** Erro na moldura do site: esta tela entra no lugar da página inteira. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <html lang="pt-BR">
      <body className="flex min-h-dvh flex-col font-sans">
        <title>Algo deu errado</title>
        <ErrorNotice retry={retry} />
      </body>
    </html>
  );
}
