'use client';

import { Camera, ChevronLeft, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Stepper } from '@/components/catalog/product-sheet';
import { Alert, Button, Select } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL, type StoreSummary } from '@/lib/api';
import { PAYMENT_LABEL } from '@/lib/orders';
import { getPaperTab, paperTabToday, readPaperTab, ReadError, type PaperTabSetup, type ReadResult } from '@/lib/paper-tab';

const METHODS = ['pix', 'cash', 'credit_card', 'debit_card', 'voucher'] as const;
type Method = (typeof METHODS)[number];

/** Leitura da comanda de papel: foto → conferência → pedido lançado (e recebido) no balcão. */
export default function ReadPaperTabPage() {
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [storeId, setStoreId] = useState('');
  const [setup, setSetup] = useState<PaperTabSetup | null>(null);
  const [error, setError] = useState('');
  /** nenhuma loja com a comanda de papel liberada pela plataforma */
  const [blocked, setBlocked] = useState(false);
  const [reading, setReading] = useState(false);
  const [result, setResult] = useState<ReadResult | null>(null);
  const [value, setValue] = useState('');
  const [qty, setQty] = useState<number[]>([]);
  const [method, setMethod] = useState<Method | ''>('');
  const [dupes, setDupes] = useState<{ id: string; number: number; totalCents: number }[]>([]);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ number: number; totalCents: number; tab: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((l) => {
        // só lojas com a comanda de papel liberada pela plataforma
        const active = l.filter((s) => s.isActive && s.modules?.paperTab);
        setBlocked(!active.length);
        setStores(active);
        setStoreId(active[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!storeId) return;
    getPaperTab(storeId)
      .then(setSetup)
      .catch((e) => setError(e.message));
  }, [storeId]);

  const config = setup?.config ?? null;
  const byId = useMemo(() => new Map((setup?.products ?? []).map((p) => [p.id, p])), [setup]);
  const open = config?.openPriceProductId ? byId.get(config.openPriceProductId) : undefined;
  const items = (config?.itemIds ?? []).map((id) => byId.get(id));
  const valueCents = parseBRL(value);
  const total = (open ? valueCents : 0) + items.reduce((n, p, i) => n + (p ? (p.promoPriceCents ?? p.priceCents) * (qty[i] ?? 0) : 0), 0);

  async function onPhoto(file: File | undefined) {
    if (!file || !config) return;
    setError('');
    setReading(true);
    setDone(null);
    try {
      const r = await readPaperTab(file, config);
      setResult(r);
      setValue(r.valueCents != null ? centsToInput(r.valueCents) : '');
      setQty(r.quantities);
      setMethod('');
      setDupes(await paperTabToday(storeId, r.number).catch(() => []));
    } catch (e) {
      setResult(null);
      setError(e instanceof ReadError ? e.message : 'Não consegui ler a foto. Tente de novo.');
    } finally {
      setReading(false);
      if (input.current) input.current.value = '';
    }
  }

  async function launch() {
    if (!result || !config) return;
    setError('');
    const lines = [
      ...(open && valueCents > 0 ? [{ productId: open.id, quantity: 1, priceCents: valueCents, options: [] }] : []),
      ...items.flatMap((p, i) => (p && qty[i] > 0 ? [{ productId: p.id, quantity: qty[i], options: [] }] : [])),
    ];
    if (!lines.length) return setError('Nada para lançar: a comanda está vazia.');
    if (!method) return setError('Escolha a forma de pagamento.');
    setSaving(true);
    try {
      const order = await api<{ id: string; number: number; totalCents: number }>(`/stores/${storeId}/orders`, {
        method: 'POST',
        json: {
          channel: 'counter',
          type: 'dine_in',
          tableLabel: `Comanda ${String(result.number).padStart(3, '0')}`,
          serviceFee: false,
          customer: {},
          paymentMethod: method,
          isPaid: true,
          startPreparing: false,
          items: lines,
          paperTab: { number: result.number, photo: result.photoUrl },
        },
      });
      // já recebido no balcão: o pedido não fica no quadro
      await api(`/orders/${order.id}/status`, { method: 'PUT', json: { status: 'completed' } }).catch(() => undefined);
      setDone({ number: order.number, totalCents: order.totalCents, tab: result.number });
      setResult(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (blocked)
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-4">
        <h1 className="text-xl font-semibold md:text-2xl">Ler comanda</h1>
        <Alert kind="info">A comanda de papel não está liberada para a sua loja. Fale com o suporte para contratar.</Alert>
      </div>
    );

  const camera = (
    <>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onPhoto(e.target.files?.[0])} />
      <button
        type="button"
        disabled={reading || !config}
        onClick={() => input.current?.click()}
        className="flex w-full items-center justify-center gap-3 rounded-2xl bg-brand px-6 py-6 text-xl font-bold text-brand-contrast disabled:opacity-50"
      >
        <Camera aria-hidden className="h-7 w-7" /> {reading ? 'Lendo a comanda…' : result ? 'Fotografar de novo' : 'Fotografar comanda'}
      </button>
    </>
  );

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <header className="flex items-center gap-2">
        <Link href="/painel/comanda-papel?tipo=mao" className="rounded-lg p-2 hover:bg-zinc-100" aria-label="Voltar">
          <ChevronLeft aria-hidden className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-xl font-semibold">Ler comanda</h1>
        {stores.length > 1 && (
          <Select value={storeId} onChange={(e) => setStoreId(e.target.value)} className="w-auto" aria-label="Loja">
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
      </header>

      {setup && !config && (
        <Alert kind="info">
          Monte o modelo da comanda primeiro em <Link href="/painel/comanda-papel?tipo=mao" className="underline">Comandas</Link>.
        </Alert>
      )}
      {error && <Alert>{error}</Alert>}

      {done && (
        <div className="rounded-2xl bg-emerald-50 p-5 text-center text-emerald-800 ring-1 ring-emerald-200">
          <p className="text-lg font-semibold">
            Comanda {String(done.tab).padStart(3, '0')} lançada: pedido #{done.number}
          </p>
          <p className="text-2xl font-bold">{formatBRL(done.totalCents)}</p>
          <p className="text-sm">Recebido e concluído. Pode devolver a comanda para a pilha.</p>
        </div>
      )}

      {!result && camera}
      {!result && !done && config && (
        <p className="text-center text-sm text-zinc-500">Enquadre a comanda inteira, com os 4 quadrados pretos aparecendo. Pode ser na mesa ou na mão.</p>
      )}

      {result && (
        <>
          <div className="flex items-baseline justify-between">
            <h2 className="text-2xl font-bold">Comanda Nº {String(result.number).padStart(3, '0')}</h2>
            <button type="button" onClick={() => setResult(null)} className="flex items-center gap-1 text-sm text-zinc-600 hover:underline">
              <RotateCcw aria-hidden className="h-4 w-4" /> Ler outra
            </button>
          </div>
          {dupes.length > 0 && (
            <Alert>
              Esta comanda já foi lançada hoje: {dupes.map((d) => `pedido #${d.number} (${formatBRL(d.totalCents)})`).join(', ')}. Confira antes de lançar de novo.
            </Alert>
          )}
          {result.warnings.map((w) => (
            <Alert key={w} kind="info">
              {w}
            </Alert>
          ))}

          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200">
            <p className="mb-3 text-sm text-zinc-500">Confira com a comanda e corrija se precisar.</p>
            <ul className="divide-y divide-zinc-100">
              {open && (
                <li className="flex items-center gap-3 py-2">
                  <span className="flex-1 font-medium">{open.name}</span>
                  <label className="flex items-center gap-1 text-sm">
                    R$
                    <input
                      inputMode="decimal"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      placeholder="0,00"
                      className="w-24 rounded-lg border border-zinc-300 px-2 py-1.5 text-right text-lg font-semibold"
                      aria-label={`Valor de ${open.name}`}
                    />
                  </label>
                </li>
              )}
              {items.map((p, i) =>
                p ? (
                  <li key={p.id} className={`flex items-center gap-3 py-2 ${qty[i] ? '' : 'text-zinc-400'}`}>
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="text-xs">{formatBRL(p.promoPriceCents ?? p.priceCents)}</span>
                    <Stepper value={qty[i] ?? 0} onChange={(v) => setQty((q) => q.map((x, k) => (k === i ? Math.max(0, v) : x)))} label={`Quantidade de ${p.name}`} />
                  </li>
                ) : null,
              )}
            </ul>
            <div className="mt-3 flex items-baseline justify-between border-t border-zinc-200 pt-3">
              <span className="text-lg font-semibold">Total</span>
              <span className="text-2xl font-bold">{formatBRL(total)}</span>
            </div>
          </div>

          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200">
            <p className="mb-2 font-medium">Forma de pagamento</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={`rounded-xl px-3 py-3 text-sm font-semibold ring-1 ${method === m ? 'bg-brand text-brand-contrast ring-brand' : 'bg-white ring-zinc-300'}`}
                >
                  {PAYMENT_LABEL[m]}
                </button>
              ))}
            </div>
          </div>

          <Button onClick={launch} disabled={saving || total <= 0} className="py-4 text-lg">
            {saving ? 'Lançando…' : `Receber e lançar ${formatBRL(total)}`}
          </Button>

          <details className="rounded-2xl bg-white p-3 ring-1 ring-zinc-200">
            <summary className="cursor-pointer text-sm text-zinc-600">Ver a comanda lida</summary>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={result.previewUrl} alt="Comanda lida, com as marcações destacadas" className="mt-2 w-full rounded-lg" />
          </details>
          {camera}
        </>
      )}
    </div>
  );
}
