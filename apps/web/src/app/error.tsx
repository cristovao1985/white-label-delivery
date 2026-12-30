'use client';

import { useEffect } from 'react';
import { ErrorNotice } from '@/components/site/oxe-notice';

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return <ErrorNotice retry={retry} />;
}
