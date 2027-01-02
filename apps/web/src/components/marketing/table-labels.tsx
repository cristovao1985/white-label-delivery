'use client';

import { useEffect, useMemo, useState } from 'react';
import { Printer, Tag } from 'lucide-react';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import type { Branding, StoreSummary } from '@/lib/api';
import { shortCatalogUrl } from '@/lib/catalog-link';
import { notify } from '@/lib/notify';
import { withSource } from '@/lib/order-source';
import { printHtml } from '@/lib/print-frame';
import { NoProgram, readSetup, sendTo } from '@/lib/printers';
import { LABEL_MODELS, drawLabels, labelsHtml, type LabelModel, type LabelPaper } from '@/lib/table-labels';

/** Etiquetas com o número da mesa e o QR Code do cardápio: 10 × 15 cm ou impressora de cupom (80 mm). */
export function TableLabelsSection({ branding, stores }: { branding: Branding; stores: StoreSummary[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section id="etiquetas-de-mesa" className="rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 text-left">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-contrast">
          <Tag aria-hidden className="h-5 w-5" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Etiquetas de mesa</span>
          <span className="block text-sm text-zinc-500">Número da mesa e QR Code do cardápio, em preto e branco: etiqueta de 10 × 15 cm ou impressora de 80 mm.</span>
        </span>
        <span className="shrink-0 text-sm font-medium text-brand">{open ? 'Fechar' : 'Criar etiquetas'}</span>
      </button>
      {open && <Editor branding={branding} stores={stores} />}
    </section>
  );
}

const MAX_TABLE = 999;
const MAX_LABELS = 100;
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 3);

function Editor({ branding, stores }: { branding: Branding; stores: StoreSummary[] }) {
  const [storeId, setStoreId] = useState(stores[0]?.id ?? '');
  const store = stores.find((s) => s.id === storeId);
  const [model, setModel] = useState<LabelModel>('classico');
  const [name, setName] = useState(branding.displayName);
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState(String(Math.min(store?.tableCount || 10, MAX_LABELS)));
  const [paper, setPaper] = useState<LabelPaper>('10x15');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [thumbs, setThumbs] = useState<Partial<Record<LabelModel, string>>>({});

  const link = branding.slug && store ? withSource(shortCatalogUrl(branding, store.slug, stores.length), 'panfleto') : '';
  const shownName = name.trim() || branding.displayName;
  const first = Number(from);
  const last = Number(to);
  const problem =
    !first || !last || first > MAX_TABLE || last > MAX_TABLE
      ? 'Informe a primeira e a última mesa.'
      : last < first
        ? 'A última mesa precisa ser igual ou maior que a primeira.'
        : last - first >= MAX_LABELS
          ? `Imprima até ${MAX_LABELS} etiquetas por vez.`
          : '';
  const tables = useMemo(() => (problem ? [] : Array.from({ length: last - first + 1 }, (_, i) => first + i)), [problem, first, last]);
  const sample = first || 1;

  useEffect(() => {
    if (!link) return;
    const t = setTimeout(
      () => setThumbs(Object.fromEntries(LABEL_MODELS.map((m) => [m.id, drawLabels({ model: m.id, name: shownName, link, tables: [sample], paper })[0]]))),
      200,
    );
    return () => clearTimeout(t);
  }, [link, shownName, sample, paper]);

  function changeStore(id: string) {
    setStoreId(id);
    setFrom('1');
    setTo(String(Math.min(stores.find((s) => s.id === id)?.tableCount || 10, MAX_LABELS)));
  }

  async function print() {
    if (!tables.length || !link) return;
    setError('');
    const labels = drawLabels({ model, name: shownName, link, tables, paper });
    const printer = paper === '80mm' ? readSetup()?.printers.cashier : undefined;
    if (!printer) {
      const w = window.open('', '_blank', 'width=480,height=760');
      if (!w) return setError('O navegador bloqueou a janela de impressão. Libere os pop-ups deste site e tente de novo.');
      w.document.write(labelsHtml(labels, paper, true));
      w.document.close();
      // um instante para as letras entrarem antes da prévia
      setTimeout(() => w.print(), 300);
      return;
    }
    // impressora escolhida em Impressoras: uma etiqueta por vez, cortada, e para na primeira que falhar
    setBusy(true);
    let at = 0;
    try {
      for (; at < labels.length; at++) await sendTo('cashier', `Etiqueta da mesa ${tables[at]}`, labelsHtml([labels[at]], paper));
      notify.success(labels.length === 1 ? 'Etiqueta enviada' : `${labels.length} etiquetas enviadas`, printer);
    } catch (e) {
      if (e instanceof NoProgram && at === 0) await printHtml(async () => labelsHtml(labels, paper), 'Etiquetas de mesa');
      else {
        setFrom(String(tables[at]));
        setError(`A etiqueta da mesa ${tables[at]} não saiu. ${(e as Error).message} Confira a impressora e imprima de novo a partir dela.`);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-4 border-t border-zinc-100 pt-4">
      {error && <Alert>{error}</Alert>}

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Modelo</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {LABEL_MODELS.map((m) => (
            <label key={m.id} className="cursor-pointer">
              <input type="radio" name="modelo-etiqueta" value={m.id} checked={model === m.id} onChange={() => setModel(m.id)} className="peer sr-only" />
              <span
                aria-hidden
                className="block aspect-[2/3] overflow-hidden rounded-lg bg-white ring-1 ring-zinc-300 peer-checked:ring-4 peer-checked:ring-brand peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-zinc-900 [&>svg]:h-full [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: thumbs[m.id] ?? '' }}
              />
              <span className="mt-2 block text-center text-sm text-zinc-700 peer-checked:font-semibold peer-checked:text-zinc-950">{m.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {stores.length > 1 && (
          <div className="col-span-2 sm:col-span-4">
            <Field label="Loja">
              <Select value={storeId} onChange={(e) => changeStore(e.target.value)}>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        <div className="col-span-2">
          <Field label="Nome na etiqueta">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={45} />
          </Field>
        </div>
        <Field label="Da mesa">
          <Input inputMode="numeric" value={from} onChange={(e) => setFrom(digits(e.target.value))} />
        </Field>
        <Field label="Até a mesa">
          <Input inputMode="numeric" value={to} onChange={(e) => setTo(digits(e.target.value))} />
        </Field>
        <div className="col-span-2">
          <Field label="Papel">
            <Select value={paper} onChange={(e) => setPaper(e.target.value as LabelPaper)}>
              <option value="10x15">Etiqueta 10 × 15 cm</option>
              <option value="80mm">Impressora de cupom (80 mm)</option>
            </Select>
          </Field>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={print} disabled={busy || !!problem || !link}>
          <Printer aria-hidden className="h-4 w-4" />
          {busy ? 'Imprimindo…' : tables.length > 1 ? `Imprimir ${tables.length} etiquetas` : 'Imprimir etiqueta'}
        </Button>
        {problem && (
          <p role="status" className="text-sm text-red-700">
            {problem}
          </p>
        )}
      </div>
      <p className="text-sm text-zinc-600">
        {paper === '10x15'
          ? 'Na janela de impressão, escolha a etiquetadora, papel 100 × 150 mm, orientação Retrato, escala 100% e sem margens.'
          : 'Com a impressora do caixa escolhida em Impressoras, sai direto. Na janela do navegador, use orientação Retrato e escala 100%. O papel de cupom apaga com o tempo.'}{' '}
        Imprima uma e leia o QR Code com o celular antes de fazer todas.
      </p>
    </div>
  );
}
