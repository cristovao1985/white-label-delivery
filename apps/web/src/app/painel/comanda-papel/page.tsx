'use client';

import { ArrowDown, ArrowUp, Camera, Printer, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Field, Input, Select } from '@/components/ui';
import { api, formatBRL, type StoreSummary } from '@/lib/api';
import {
  getPaperTab,
  PAPER_SIZE_LABEL,
  PAPER_TAB_MAX_ITEMS,
  PAPER_TAB_MAX_NUMBER,
  paperTabPrintHtml,
  paperTabSvg,
  savePaperTab,
  type PaperSize,
  type PaperTabSetup,
} from '@/lib/paper-tab';

/** Comanda de papel: modelo, impressão e atalho para a leitura pela câmera. */
export default function PaperTabPage() {
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [storeId, setStoreId] = useState('');
  const [setup, setSetup] = useState<PaperTabSetup | null>(null);
  const [openId, setOpenId] = useState('');
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [paper, setPaper] = useState<PaperSize>('a4');
  const [error, setError] = useState('');
  /** nenhuma loja com a comanda de papel liberada pela plataforma */
  const [blocked, setBlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState('20');
  /** A4: 4 por folha (menores) ou 2 por folha (maiores) */
  const [perSheet, setPerSheet] = useState<2 | 4>(4);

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
      .then((s) => {
        setSetup(s);
        setOpenId(s.config?.openPriceProductId ?? '');
        setItemIds(s.config?.itemIds ?? []);
        setPaper(s.config?.paper ?? 'a4');
      })
      .catch((e) => setError(e.message));
  }, [storeId]);

  const products = useMemo(() => setup?.products ?? [], [setup]);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const openProducts = products.filter((p) => p.openPrice);
  const countable = products.filter((p) => !p.openPrice && !p.soldByWeight && !itemIds.includes(p.id));
  const saved = setup?.config;
  const dirty = !saved || (saved.openPriceProductId ?? '') !== openId || saved.itemIds.join() !== itemIds.join() || (saved.paper ?? 'a4') !== paper;
  const ready = !!saved && !dirty && (saved.openPriceProductId || saved.itemIds.length);

  async function save() {
    setSaving(true);
    setError('');
    try {
      const config = await savePaperTab(storeId, { openPriceProductId: openId || null, itemIds, paper });
      setSetup((s) => (s ? { ...s, config } : s));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function move(i: number, d: -1 | 1) {
    setItemIds((l) => {
      const n = [...l];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  }

  function print() {
    if (!setup?.config) return;
    const a = Math.max(1, Math.min(PAPER_TAB_MAX_NUMBER, Number(from) || 1));
    const b = Math.max(a, Math.min(PAPER_TAB_MAX_NUMBER, a + 199, Number(to) || a));
    const w = window.open('', '_blank');
    if (!w) return setError('O navegador bloqueou a janela de impressão. Permita pop-ups para este site.');
    w.document.write(paperTabPrintHtml({ brandName: setup.brandName, storeName: setup.storeName, from: a, to: b, config: setup.config, products, perSheet }));
    w.document.close();
  }

  if (blocked)
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-4">
        <h1 className="text-xl font-semibold md:text-2xl">Comanda de papel</h1>
        <Alert kind="info">A comanda de papel não está liberada para a sua loja. Fale com o suporte para contratar.</Alert>
      </div>
    );

  const preview = setup?.config && ready ? paperTabSvg({ brandName: setup.brandName, storeName: setup.storeName, number: 1, config: setup.config, products }) : null;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-xl font-semibold md:text-2xl">Comanda de papel</h1>
          <p className="text-sm text-zinc-500">
            Imprima a comanda padrão, o atendente pinta as bolinhas e o caixa lança o pedido com a câmera do celular.
          </p>
        </div>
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
      {error && <Alert>{error}</Alert>}

      <Link
        href="/painel/comanda-papel/ler"
        aria-disabled={!ready}
        className={`flex items-center justify-center gap-3 rounded-2xl px-6 py-5 text-lg font-semibold ${ready ? 'bg-brand text-brand-contrast' : 'pointer-events-none bg-zinc-200 text-zinc-500'}`}
      >
        <Camera aria-hidden className="h-6 w-6" /> Ler comanda com a câmera
      </Link>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <Card title="1. Modelo da comanda">
          <div className="flex flex-col gap-4">
            <Field label="Onde imprimir" hint="A térmica de 80 mm é a mesma dos pedidos: sai uma comanda por corte, sem precisar de folha.">
              <Select value={paper} onChange={(e) => setPaper(e.target.value as PaperSize)}>
                {(Object.keys(PAPER_SIZE_LABEL) as PaperSize[]).map((k) => (
                  <option key={k} value={k}>
                    {PAPER_SIZE_LABEL[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Linha do valor (self-service por valor)" hint="Produto marcado como “Valor na hora” no cardápio. O atendente pinta o valor da balança.">
              <Select value={openId} onChange={(e) => setOpenId(e.target.value)}>
                <option value="">Sem linha de valor</option>
                {openProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            {!openProducts.length && (
              <p className="-mt-2 text-xs text-zinc-500">
                Para ter a linha do valor, cadastre um produto (ex.: “Self-service”) e marque <strong>Valor na hora</strong> no Cardápio.
              </p>
            )}

            <div>
              <p className="mb-2 text-sm font-medium">
                Itens com quantidade ({itemIds.length}/{PAPER_TAB_MAX_ITEMS})
              </p>
              <ul className="flex flex-col gap-1">
                {itemIds.map((id, i) => {
                  const p = byId.get(id);
                  return (
                    <li key={id} className="flex items-center gap-2 rounded-lg bg-zinc-50 px-3 py-1.5 text-sm ring-1 ring-zinc-200">
                      <span className="min-w-0 flex-1 truncate">{p?.name ?? 'Produto removido'}</span>
                      {p && <span className="text-xs text-zinc-500">{formatBRL(p.promoPriceCents ?? p.priceCents)}</span>}
                      <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 hover:bg-zinc-200 disabled:opacity-30" aria-label="Subir">
                        <ArrowUp aria-hidden className="h-4 w-4" />
                      </button>
                      <button type="button" disabled={i === itemIds.length - 1} onClick={() => move(i, 1)} className="rounded p-1 hover:bg-zinc-200 disabled:opacity-30" aria-label="Descer">
                        <ArrowDown aria-hidden className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => setItemIds((l) => l.filter((x) => x !== id))} className="rounded p-1 text-red-600 hover:bg-red-50" aria-label="Tirar">
                        <X aria-hidden className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {itemIds.length < PAPER_TAB_MAX_ITEMS && (
                <Select value="" onChange={(e) => e.target.value && setItemIds((l) => [...l, e.target.value])} className="mt-2 w-full max-w-full" aria-label="Adicionar item">
                  <option value="">+ Adicionar item (bebidas, sobremesas, prato feito…)</option>
                  {countable.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.categoryName} · {p.name}
                    </option>
                  ))}
                </Select>
              )}
            </div>

            <div className="flex items-center gap-3">
              <Button onClick={save} disabled={saving || !dirty || (!openId && !itemIds.length)}>
                {saving ? 'Salvando…' : 'Salvar modelo'}
              </Button>
              {saved && dirty && <span className="text-xs text-amber-700">Ao salvar, comandas impressas com o modelo anterior deixam de ser lidas: imprima de novo.</span>}
            </div>
          </div>
        </Card>

        <div className="flex flex-col gap-4">
          <Card title="2. Imprimir">
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Da comanda">
                  <Input inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, '').slice(0, 3))} />
                </Field>
                <Field label="Até a">
                  <Input inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, '').slice(0, 3))} />
                </Field>
              </div>
              {saved?.paper !== 'roll80' && (
                <Field label="Comandas por folha A4">
                  <Select value={perSheet} onChange={(e) => setPerSheet(Number(e.target.value) as 2 | 4)}>
                    <option value={4}>4 por folha (economiza papel)</option>
                    <option value={2}>2 por folha (maiores, bolinhas mais fáceis de pintar)</option>
                  </Select>
                </Field>
              )}
              <Button onClick={print} disabled={!ready}>
                <Printer aria-hidden className="h-4 w-4" /> {saved?.paper === 'roll80' ? 'Imprimir na térmica (80 mm)' : `Imprimir (${perSheet} por folha A4)`}
              </Button>
              <p className="text-xs text-zinc-500">
                Números de 1 a {PAPER_TAB_MAX_NUMBER}, até 200 por vez.{' '}
                {saved?.paper === 'roll80'
                  ? 'Na janela de impressão, escolha a impressora térmica, margens “Nenhuma” e escala 100%.'
                  : 'Papel comum, folha em pé (Retrato); não precisa de impressora especial.'}
              </p>
            </div>
          </Card>
          {preview && (
            <Card title="Como fica">
              <div className={`mx-auto w-full [&_svg]:h-auto [&_svg]:w-full ${saved?.paper === 'roll80' ? 'max-w-[12rem] shadow ring-1 ring-zinc-200' : 'max-w-xs'}`} dangerouslySetInnerHTML={{ __html: preview }} />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
