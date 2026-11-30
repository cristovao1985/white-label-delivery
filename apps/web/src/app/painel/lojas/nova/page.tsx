'use client';

import { useRouter } from 'next/navigation';
import { StoreForm } from '@/components/store-form';
import { api } from '@/lib/api';

export default function NewStorePage() {
  const router = useRouter();
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <h1 className="text-2xl font-semibold">Nova loja</h1>
      <StoreForm
        submitLabel="Criar loja"
        onSubmit={async (data) => {
          const { id } = await api<{ id: string }>('/stores', { method: 'POST', json: data });
          router.replace(`/painel/lojas/${id}?aba=horarios`);
        }}
      />
    </div>
  );
}
