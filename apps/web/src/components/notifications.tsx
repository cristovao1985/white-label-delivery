'use client';

import { useEffect, useState } from 'react';
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-react';
import { onNotify, type Notice, type NotifyKind } from '@/lib/notify';

/** quanto tempo cada tipo fica na tela */
const DURATION: Record<NotifyKind, number> = { success: 3500, info: 5000, warning: 7000, error: 9000 };
const STYLE: Record<NotifyKind, { icon: typeof Info; ring: string; iconColor: string }> = {
  success: { icon: CircleCheck, ring: 'ring-emerald-200', iconColor: 'text-emerald-600' },
  error: { icon: CircleX, ring: 'ring-red-200', iconColor: 'text-red-600' },
  warning: { icon: TriangleAlert, ring: 'ring-amber-200', iconColor: 'text-amber-600' },
  info: { icon: Info, ring: 'ring-sky-200', iconColor: 'text-sky-600' },
};

/** Lista de avisos (vai dentro da área fixa do canto superior direito). */
export function Notifications() {
  const [list, setList] = useState<Notice[]>([]);

  useEffect(
    () =>
      onNotify((n) => {
        // mesmo aviso repetido em seguida: troca pelo novo em vez de empilhar
        setList((cur) => [...cur.filter((x) => x.title !== n.title || x.message !== n.message), n].slice(-4));
        setTimeout(() => setList((cur) => cur.filter((x) => x.id !== n.id)), Math.max(DURATION[n.kind], `${n.title}${n.message ?? ''}`.length * 90)); // texto maior fica mais tempo
      }),
    [],
  );

  return list.map((n) => {
    const s = STYLE[n.kind];
    const Icon = s.icon;
    return (
      <div key={n.id} role={n.kind === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-xl bg-white p-3 text-zinc-900 shadow-xl ring-1 ${s.ring}`}>
        <Icon aria-hidden className={`mt-0.5 h-5 w-5 shrink-0 ${s.iconColor}`} strokeWidth={2} />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold">{n.title}</p>
          {n.message && <p className="mt-0.5 whitespace-pre-line text-zinc-600">{n.message}</p>}
        </div>
        <button onClick={() => setList((cur) => cur.filter((x) => x.id !== n.id))} aria-label="Fechar aviso" className="rounded p-1 text-zinc-400 hover:text-zinc-700">
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
    );
  });
}
