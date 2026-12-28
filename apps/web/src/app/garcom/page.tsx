'use client';

import { Suspense } from 'react';
import { WaiterApp } from '@/components/waiter-app/waiter-app';

export default function WaiterAppPage() {
  return (
    <Suspense fallback={null}>
      <WaiterApp />
    </Suspense>
  );
}
