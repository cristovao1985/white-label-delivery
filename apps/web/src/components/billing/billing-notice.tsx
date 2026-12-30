'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { BILLING_EVENT, showDate } from '@/lib/billing';

export interface BillingStatus {
  /** tem mensalidade cobrada pelo sistema: mostra o item no menu */
  visible: boolean;
  next: { dueDate: string; description: string } | null;
  overdue: number;
  today: string;
}

const HIDDEN_KEY = 'dwl.mensalidade-aviso';

/** Só o dono paga a mensalidade: para os outros perfis, nada é consultado. */
export function useBillingStatus(owner: boolean) {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  useEffect(() => {
    if (!owner) return;
    let alive = true;
    const load = () =>
      api<BillingStatus>('/billing/status')
        .then((s) => alive && setStatus(s))
        .catch(() => {});
    load();
    // painel aberto o dia inteiro no balcão
    const timer = setInterval(load, 60 * 60_000);
    window.addEventListener(BILLING_EVENT, load);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener(BILLING_EVENT, load);
    };
  }, [owner]);
  return owner ? status : null;
}

/** Faixa no alto do painel: fatura aberta ou atrasada. Fechada, só volta no dia seguinte. */
export function BillingNotice({ status }: { status: BillingStatus | null }) {
  const [hidden, setHidden] = useState(() => (typeof window === 'undefined' ? '' : localStorage.getItem(HIDDEN_KEY)));
  if (!status?.next || hidden === status.today) return null;
  const late = status.overdue > 0;
  const text = late
    ? status.overdue === 1
      ? `Sua mensalidade venceu em ${showDate(status.next.dueDate)}.`
      : `Você tem ${status.overdue} mensalidades atrasadas.`
    : status.next.dueDate === status.today
      ? 'Sua mensalidade vence hoje.'
      : `Sua mensalidade vence em ${showDate(status.next.dueDate)}.`;
  return (
    <div className={`flex items-center gap-3 px-4 py-2 text-sm ${late ? 'bg-red-100 text-red-900' : 'bg-amber-100 text-amber-950'}`}>
      <span className="min-w-0">{text}</span>
      <Link href="/painel/mensalidade" className="ml-auto shrink-0 font-semibold underline">
        Ver e pagar
      </Link>
      <button
        onClick={() => {
          localStorage.setItem(HIDDEN_KEY, status.today);
          setHidden(status.today);
        }}
        aria-label="Fechar o aviso por hoje"
        title="Fechar por hoje"
        className="-mr-1 shrink-0 px-1 text-lg leading-none opacity-70 hover:opacity-100"
      >
        ×
      </button>
    </div>
  );
}
