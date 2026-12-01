'use client';

import { useState } from 'react';
import { TicketPercent, X } from 'lucide-react';
import { formatBRL } from '@/lib/api';
import { PUBLIC_API_URL } from '@/lib/catalog';
import type { AppliedCoupon, PublicCoupon } from '@/lib/coupons';

/** Campo "Cupom de desconto" da finalização: aplica pela API e mostra os cupons públicos da loja. */
export function CouponField({
  tenantKey,
  storeSlug,
  orderType,
  subtotalCents,
  deliveryFeeCents,
  phone,
  applied,
  discountCents,
  problem,
  publicCoupons,
  onApply,
  error,
  onError,
}: {
  tenantKey: string;
  storeSlug: string;
  orderType: string;
  subtotalCents: number;
  deliveryFeeCents: number;
  phone: string;
  applied: AppliedCoupon | null;
  /** desconto com o pedido como está agora */
  discountCents: number;
  /** motivo de o cupom aplicado não valer agora (pedido mínimo, modalidade…) */
  problem: string | null;
  publicCoupons: PublicCoupon[];
  onApply: (c: AppliedCoupon | null) => void;
  error: string;
  onError: (msg: string) => void;
}) {
  const [code, setCode] = useState('');
  const [open, setOpen] = useState(publicCoupons.length > 0);
  const [busy, setBusy] = useState(false);

  async function apply(value = code) {
    const c = value.trim();
    if (!c) return;
    setBusy(true);
    onError('');
    try {
      const res = await fetch(`${PUBLIC_API_URL}/public/catalog/${tenantKey}/stores/${storeSlug}/coupons/validate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: c, type: orderType, subtotalCents, deliveryFeeCents, ...(phone.replace(/\D/g, '').length >= 10 ? { phone } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(Array.isArray(data.message) ? data.message.join('\n') : (data.message ?? 'Não foi possível aplicar o cupom'));
        return;
      }
      onApply(data as AppliedCoupon);
      setCode('');
    } catch {
      onError('Sem conexão. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  if (applied) {
    return (
      <div className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${problem ? 'border-amber-300 bg-amber-50' : 'border-emerald-300 bg-emerald-50'}`}>
        <TicketPercent aria-hidden className={`h-5 w-5 shrink-0 ${problem ? 'text-amber-700' : 'text-emerald-700'}`} strokeWidth={1.75} />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold">
            {applied.code}
            {!problem && <span className="ml-1 font-normal text-emerald-800">· − {formatBRL(discountCents)}</span>}
          </p>
          <p className={problem ? 'text-amber-800' : 'truncate text-zinc-600'}>{problem ?? applied.description ?? 'Cupom aplicado'}</p>
        </div>
        <button type="button" onClick={() => onApply(null)} aria-label="Remover cupom" className="rounded-lg p-1 text-zinc-500 hover:bg-white hover:text-zinc-800">
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-2 text-sm font-medium text-zinc-700 hover:underline">
        <TicketPercent aria-hidden className="h-4 w-4" strokeWidth={1.75} />
        Tem um cupom de desconto?
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              apply();
            }
          }}
          placeholder="Código do cupom"
          autoCapitalize="characters"
          autoComplete="off"
          aria-label="Código do cupom"
          className="min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 py-2 uppercase outline-none focus:border-brand"
        />
        <button type="button" onClick={() => apply()} disabled={busy || !code.trim()} className="rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white disabled:opacity-50">
          {busy ? '…' : 'Aplicar'}
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {publicCoupons.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {publicCoupons.map((c) => (
            <li key={c.code} className="flex items-center gap-2 rounded-lg border border-dashed border-zinc-300 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{c.code}</span>
                <span className="block truncate text-xs text-zinc-500">{c.description || c.summary}</span>
              </span>
              <button type="button" onClick={() => apply(c.code)} disabled={busy} className="shrink-0 font-medium text-zinc-900 underline">
                Usar
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
