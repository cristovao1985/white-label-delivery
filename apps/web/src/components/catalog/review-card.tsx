'use client';

import { useState } from 'react';
import { Star } from 'lucide-react';
import { PUBLIC_API_URL } from '@/lib/catalog';

const LABELS = ['', 'Muito ruim', 'Ruim', 'Ok', 'Bom', 'Excelente'];

function Stars({ value, onPick, size = 'h-8 w-8' }: { value: number; onPick?: (n: number) => void; size?: string }) {
  return (
    <div className="flex gap-1" role={onPick ? 'radiogroup' : undefined} aria-label="Nota">
      {[1, 2, 3, 4, 5].map((n) => {
        const icon = <Star aria-hidden strokeWidth={1.5} className={`${size} ${n <= value ? 'fill-amber-400 text-amber-400' : 'text-zinc-300'}`} />;
        return onPick ? (
          <button key={n} type="button" role="radio" aria-checked={n === value} aria-label={`${n} estrela${n > 1 ? 's' : ''}: ${LABELS[n]}`} onClick={() => onPick(n)} className="rounded-md p-0.5 active:scale-90">
            {icon}
          </button>
        ) : (
          <span key={n}>{icon}</span>
        );
      })}
    </div>
  );
}

/** "Como foi seu pedido?": estrelas e comentário opcional, uma vez por pedido. Só a loja vê. */
export function ReviewCard({
  tenantKey,
  orderId,
  review,
  onSaved,
}: {
  tenantKey: string;
  orderId: string;
  review: { rating: number; comment: string | null } | null;
  onSaved: (r: { rating: number; comment: string | null }) => void;
}) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (review) {
    return (
      <section className="flex flex-col items-center gap-1 rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-zinc-200">
        <Stars value={review.rating} size="h-6 w-6" />
        <p className="text-sm font-medium">Obrigado pela avaliação!</p>
        {review.comment && <p className="text-sm italic text-zinc-500">“{review.comment}”</p>}
      </section>
    );
  }

  async function send() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${PUBLIC_API_URL}/public/catalog/${tenantKey}/orders/${orderId}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rating, ...(comment.trim() ? { comment: comment.trim() } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message ?? 'Não foi possível enviar agora. Tente de novo.');
      onSaved(data);
    } catch (e) {
      setError(e instanceof TypeError ? 'Sem conexão. Tente de novo.' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col items-center gap-3 rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-zinc-200">
      <div>
        <h2 className="font-semibold">Como foi seu pedido?</h2>
        <p className="text-sm text-zinc-500">Sua nota vai direto para a loja.</p>
      </div>
      <Stars value={rating} onPick={setRating} />
      {rating > 0 && (
        <>
          <p className="-mt-1 text-sm font-medium text-zinc-700">{LABELS[rating]}</p>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={500}
            placeholder={rating <= 3 ? 'O que podemos melhorar? (opcional)' : 'Quer deixar um recado? (opcional)'}
            className="min-h-16 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-left text-sm outline-none focus:border-brand"
          />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button onClick={send} disabled={busy} className="w-full rounded-xl bg-brand py-2.5 text-sm font-medium text-brand-contrast disabled:opacity-50">
            {busy ? 'Enviando…' : 'Enviar avaliação'}
          </button>
        </>
      )}
    </section>
  );
}
