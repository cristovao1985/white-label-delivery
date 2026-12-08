'use client';

import { Suspense } from 'react';
import { CourierApp } from '@/components/courier-app/courier-app';

export default function CourierAppPage() {
  return (
    <Suspense fallback={null}>
      <CourierApp />
    </Suspense>
  );
}
