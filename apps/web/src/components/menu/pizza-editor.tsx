'use client';

import { useMemo, useState } from 'react';
import { Alert, Badge, Button, Input, Modal, Switch, Textarea } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL, type Category, type OptionGroup, type PizzaSize } from '@/lib/api';
import { CHOICE_LABELS, SIZE_PRESETS, isOnlySize, sizedLabels } from '@/lib/sized';
import { ActionsMenu } from './actions-menu';
import { ImageField } from './image-field';
import { SaleDaysField } from './sale-days-field';
import { saleDaysLabel } from '@/lib/sale-days';

interface SizeRow {
  key: string;
  id?: string;
  name: string;
  slices: string;
  maxFlavors: number;
}

interface FlavorRow {
  key: string;
  id?: string;
  name: string;
  description: string;
  imageUrl: string;
  isAvailable: boolean;
  /** dias de venda (vazio = todos) */
  saleDays: number[];
  /** sizeId -> "59,90" (vazio = não vende nesse tamanho) */
  prices: Record<string, string>;
  /** sizeId -> "49,90" (vazio = sem promoção nesse tamanho) */
  promos: Record<string, string>;
}

let seq = 0;
const k = () => `n${seq++}`;

const toRows = (c: Category): FlavorRow[] =>
  c.products.map((p) => ({
    key: p.id,
    id: p.id,
    name: p.name,
    description: p.description ?? '',
    imageUrl: p.imageUrl ?? '',
    isAvailable: p.isAvailable,
    saleDays: p.saleDays ?? [],
    prices: Object.fromEntries((c.sizes ?? []).map((s) => [s.id, p.sizePrices?.[s.id] !== undefined ? centsToInput(p.sizePrices[s.id]) : ''])),
    promos: Object.fromEntries((c.sizes ?? []).map((s) => [s.id, p.sizePromoPrices?.[s.id] !== undefined ? centsToInput(p.sizePromoPrices[s.id]) : ''])),
  }));

/** tem preço promocional em algum tamanho */
const hasPromo = (r: FlavorRow) => Object.values(r.promos).some((v) => v.trim());

/** Editor de categoria com tamanhos e sabores (pizza, açaí, sorvete, bebidas…): tamanhos, tabela de escolhas × preços, complementos por tamanho. */
export function PizzaEditor({
  category,
  optionGroups,
  onChanged,
  addSignal = 0,
  onMove,
}: {
  category: Category;
  optionGroups: OptionGroup[];
  onChanged: () => Promise<unknown> | void;
  /** muda quando o botão "+ Sabor" do cabeçalho da categoria é clicado */
  addSignal?: number;
  /** abre a janela de mover o sabor para outra categoria */
  onMove?: (p: { id: string; name: string }) => void;
}) {
  const sizes: PizzaSize[] = useMemo(() => category.sizes ?? [], [category.sizes]);
  const L = sizedLabels(category);
  const one = L.one.toLowerCase();
  const [editingSizes, setEditingSizes] = useState(sizes.length === 0);
  const [rows, setRows] = useState<FlavorRow[]>(() => toRows(category));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [saving, setSaving] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [filter, setFilter] = useState('');
  /** linha recém-criada: recebe o foco (e a tela rola até ela) */
  const [focusKey, setFocusKey] = useState<string | null>(null);
  /** linha com a janela de foto aberta */
  const [photoKey, setPhotoKey] = useState<string | null>(null);
  const photoRow = rows.find((r) => r.key === photoKey);
  /** linha com a janela de promoção aberta */
  const [promoKey, setPromoKey] = useState<string | null>(null);
  const [daysKey, setDaysKey] = useState<string | null>(null);
  const daysRow = rows.find((r) => r.key === daysKey);
  const promoRow = rows.find((r) => r.key === promoKey);

  // recarregou o cardápio (ex.: tamanhos mudaram): reconstrói a tabela se não houver edição pendente
  const [prevCategory, setPrevCategory] = useState(category);
  if (category !== prevCategory) {
    setPrevCategory(category);
    if (!dirty) setRows(toRows(category));
  }

  /** o item só muda de tamanho (batata frita P, M e G): uma linha com o próprio nome do item, sem falar em sabor nem repetir o nome */
  const [pickedOnlySize, setPickedOnlySize] = useState(false);
  const onlySize = isOnlySize({ ...category, products: rows }) && (pickedOnlySize || isOnlySize(category));

  const update = (key: string, patch: Partial<FlavorRow>) => {
    setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
    setDirty(true);
    setOk('');
  };
  const setPrice = (key: string, sizeId: string, value: string) => {
    setRows((r) => r.map((x) => (x.key === key ? { ...x, prices: { ...x.prices, [sizeId]: value } } : x)));
    setDirty(true);
    setOk('');
  };

  function addRow(name = '') {
    const key = k();
    setRows((r) => [...r, { key, name, description: '', imageUrl: '', isAvailable: true, saleDays: [], prices: Object.fromEntries(sizes.map((s) => [s.id, ''])), promos: {} }]);
    setFilter(''); // o filtro esconderia a linha nova (ainda sem nome)
    setFocusKey(key);
    setDirty(true);
    setOk('');
  }

  function startOnlySize() {
    setPickedOnlySize(true);
    addRow(L.item);
  }

  // botão "+ Sabor" do cabeçalho da categoria
  const [prevSignal, setPrevSignal] = useState(addSignal);
  if (addSignal !== prevSignal) {
    setPrevSignal(addSignal);
    if (sizes.length) addRow();
    else setEditingSizes(true);
  }

  async function removeRow(row: FlavorRow) {
    if (!row.id) {
      setRows((r) => r.filter((x) => x.key !== row.key));
      return;
    }
    if (!confirm(`Excluir "${row.name}"? Pedidos antigos continuam com o nome registrado.`)) return;
    try {
      await api(`/products/${row.id}`, { method: 'DELETE' });
      setRows((r) => r.filter((x) => x.key !== row.key));
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function adjust() {
    const v = prompt('Reajustar todos os preços em quantos %? (ex.: 10 para aumentar, -5 para reduzir)');
    if (!v) return;
    const pct = Number(v.replace(',', '.'));
    if (!Number.isFinite(pct)) return;
    setRows((r) =>
      r.map((x) => ({
        ...x,
        prices: Object.fromEntries(Object.entries(x.prices).map(([sid, p]) => [sid, p ? centsToInput(Math.round(parseBRL(p) * (1 + pct / 100))) : ''])),
        promos: Object.fromEntries(Object.entries(x.promos).map(([sid, p]) => [sid, p.trim() ? centsToInput(Math.round(parseBRL(p) * (1 + pct / 100))) : ''])),
      })),
    );
    setDirty(true);
    setOk(`Preços reajustados em ${pct}%. Confira e clique em Salvar tabela.`);
  }

  async function save() {
    setError('');
    setOk('');
    const filled = rows.filter((r) => r.name.trim());
    const bad = filled.find((r) => !Object.values(r.prices).some((p) => p.trim()));
    if (bad) return setError(`Informe o preço de pelo menos um tamanho para "${bad.name}"`);
    setSaving(true);
    try {
      await api(`/categories/${category.id}/flavors`, {
        method: 'PUT',
        json: {
          flavors: filled.map((r) => ({
            ...(r.id ? { id: r.id } : {}),
            name: r.name.trim(),
            description: r.description.trim() || null,
            imageUrl: r.imageUrl.trim() || null,
            isAvailable: r.isAvailable,
            saleDays: r.saleDays.length ? r.saleDays : null,
            prices: Object.fromEntries(sizes.map((s) => [s.id, r.prices[s.id]?.trim() ? parseBRL(r.prices[s.id]) : null])),
            promoPrices: Object.fromEntries(sizes.map((s) => [s.id, r.prices[s.id]?.trim() && r.promos[s.id]?.trim() ? parseBRL(r.promos[s.id]) : null])),
          })),
        },
      });
      setDirty(false);
      await onChanged();
      setOk(onlySize ? 'Preços salvos.' : `${filled.length} ${one}(s) salvo(s).`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const term = filter.trim().toLowerCase();
  const visible = term ? rows.filter((r) => r.name.toLowerCase().includes(term)) : rows;

  return (
    <div className="flex flex-col gap-5">
      <LabelsBar category={category} onlySize={onlySize} onChanged={onChanged} />

      {/* ------------------------------------------------------------ tamanhos */}
      <section>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold text-zinc-700">Tamanhos</h4>
          {!editingSizes &&
            sizes.map((s) => (
              <Badge key={s.id}>
                {s.name}
                {s.slices ? ` · ${s.slices} fatias` : ''}
                {onlySize ? '' : ` · ${L.count(s.maxFlavors)}`}
              </Badge>
            ))}
          {!editingSizes && (
            <button onClick={() => setEditingSizes(true)} className="text-xs font-medium text-brand hover:underline">
              Editar tamanhos
            </button>
          )}
        </div>
        {editingSizes && (
          <SizesEditor
            categoryId={category.id}
            sizes={sizes}
            choice={L}
            onPreset={async (p) => {
              // modelo escolhido: já ajusta o nome do item e das escolhas, se a categoria ainda está vazia
              if (category.itemLabel || category.products.length) return;
              await api(`/categories/${category.id}`, { method: 'PATCH', json: { itemLabel: p.itemLabel, choiceLabel: p.choiceLabel } }).catch(() => undefined);
              await onChanged();
            }}
            onCancel={sizes.length ? () => setEditingSizes(false) : undefined}
            onSaved={async () => {
              setEditingSizes(false);
              setDirty(false);
              await onChanged();
            }}
          />
        )}
      </section>

      {/* --------------------------------------------------- tabela de sabores */}
      {sizes.length > 0 && (
        <section>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-zinc-700">
              {onlySize ? 'Preço de cada tamanho' : `${L.many} e preços (${rows.filter((r) => r.name.trim()).length})`}
            </h4>
            {rows.length > 1 ? (
              <Input placeholder={`Filtrar ${one}…`} value={filter} onChange={(e) => setFilter(e.target.value)} className="order-last w-full py-1.5 text-xs sm:order-none sm:ml-auto sm:w-40" />
            ) : (
              <span className="hidden sm:ml-auto sm:block" />
            )}
            {!onlySize && (
              <Button className="py-1 text-xs" onClick={() => addRow()}>
                + {L.one}
              </Button>
            )}
            <Button variant="ghost" className="py-1 text-xs" onClick={() => setPasting(true)}>
              Colar do Excel
            </Button>
            <Button variant="ghost" className="py-1 text-xs" onClick={adjust} disabled={!rows.length}>
              Reajustar %
            </Button>
          </div>
          {/* celular: um cartão por sabor (nome inteiro e preços lado a lado, sem rolar para o lado) */}
          <ul className="flex flex-col gap-2 sm:hidden">
            {visible.map((r) => (
              <li key={r.key} className={`rounded-xl p-3 ring-1 ring-zinc-200 ${r.isAvailable ? 'bg-white' : 'bg-zinc-50 text-zinc-400'}`}>
                <div className="flex items-start gap-2">
                  <button
                    type="button"
                    onClick={() => setPhotoKey(r.key)}
                    aria-label={r.imageUrl ? 'Trocar foto' : 'Adicionar foto'}
                    className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100 text-[10px] text-zinc-400 ring-1 ring-zinc-200"
                  >
                    {r.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.imageUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      '+ foto'
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    {!onlySize && (
                      <input
                        autoFocus={r.key === focusKey}
                        onFocus={(e) => {
                          if (r.key === focusKey) {
                            e.currentTarget.scrollIntoView({ block: 'center', behavior: 'smooth' });
                            setFocusKey(null);
                          }
                        }}
                        value={r.name}
                        onChange={(e) => update(r.key, { name: e.target.value })}
                        placeholder={`Nome (${one})`}
                        aria-label={`Nome (${one})`}
                        className="w-full rounded border-0 bg-transparent p-1 font-medium outline-none focus:bg-white focus:ring-2 focus:ring-brand/30"
                      />
                    )}
                    <input
                      value={r.description}
                      onChange={(e) => update(r.key, { description: e.target.value })}
                      placeholder="Descrição / ingredientes (opcional)"
                      aria-label="Descrição"
                      className="w-full rounded border-0 bg-transparent p-1 text-xs text-zinc-500 outline-none focus:bg-white focus:ring-2 focus:ring-brand/30"
                    />
                    {r.saleDays.length > 0 && (
                      <button type="button" onClick={() => setDaysKey(r.key)} className="ml-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
                        {saleDaysLabel(r.saleDays)}
                      </button>
                    )}
                  </div>
                  <Switch label={r.isAvailable ? 'Marcar como esgotado' : 'Marcar como disponível'} checked={r.isAvailable} onChange={(v) => update(r.key, { isAvailable: v })} />
                  <ActionsMenu
                    label={`Ações de ${r.name || one}`}
                    actions={[
                      { label: hasPromo(r) ? 'Editar promoção' : 'Preço promocional', onClick: () => setPromoKey(r.key) },
                      { label: 'Dias de venda', onClick: () => setDaysKey(r.key) },
                      !!r.id && !!onMove && { label: dirty ? 'Mover (salve a tabela antes)' : 'Mover para outra categoria', onClick: () => !dirty && onMove!({ id: r.id!, name: r.name }) },
                      { label: 'Excluir', onClick: () => removeRow(r), danger: true },
                    ]}
                  />
                </div>
                <div className="mt-2 grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(sizes.length, 3)}, minmax(0, 1fr))` }}>
                  {sizes.map((s) => (
                    <label key={s.id} className="flex flex-col gap-0.5 text-[11px] text-zinc-500">
                      <span className="truncate">{s.name}</span>
                      <input
                        inputMode="decimal"
                        value={r.prices[s.id] ?? ''}
                        onChange={(e) => setPrice(r.key, s.id, e.target.value)}
                        placeholder="—"
                        className="w-full rounded-md border border-zinc-200 px-2 py-1.5 text-right text-base tabular-nums text-zinc-900 outline-none focus:border-brand"
                      />
                      <PromoTag value={r.promos[s.id]} price={r.prices[s.id]} />
                    </label>
                  ))}
                </div>
              </li>
            ))}
            {rows.length === 0 && (
              <li className="rounded-xl px-3 py-6 text-center text-sm text-zinc-500 ring-1 ring-zinc-200">
                <EmptyChoice labels={L} onOnlySize={startOnlySize} onChoice={() => addRow()} />
              </li>
            )}
          </ul>

          <div className="hidden overflow-x-auto rounded-xl ring-1 ring-zinc-200 sm:block">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
                <tr>
                  <th className="w-14 px-2 py-2 font-medium">Foto</th>
                  <th className="px-3 py-2 font-medium">{onlySize ? 'Descrição' : L.one}</th>
                  {sizes.map((s) => (
                    <th key={s.id} className="w-28 px-2 py-2 font-medium">
                      {s.name} (R$)
                    </th>
                  ))}
                  <th className="w-12 px-2 py-2 text-center font-medium" title="Disponível">
                    Disp.
                  </th>
                  <th className="w-32" />
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {visible.map((r) => (
                  <tr key={r.key} className={r.isAvailable ? '' : 'bg-zinc-50 text-zinc-400'}>
                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        onClick={() => setPhotoKey(r.key)}
                        title={r.imageUrl ? 'Trocar foto' : 'Adicionar foto'}
                        className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-lg bg-zinc-100 text-[10px] text-zinc-400 ring-1 ring-zinc-200 hover:ring-brand"
                      >
                        {r.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={r.imageUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          '+ foto'
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-1.5">
                      {!onlySize && (
                        <input
                          autoFocus={r.key === focusKey}
                          onFocus={(e) => {
                            if (r.key === focusKey) {
                              e.currentTarget.scrollIntoView({ block: 'center', behavior: 'smooth' });
                              setFocusKey(null);
                            }
                          }}
                          value={r.name}
                          onChange={(e) => update(r.key, { name: e.target.value })}
                          placeholder={`Nome (${one})`}
                          className="w-full rounded border-0 bg-transparent p-1 font-medium outline-none focus:bg-white focus:ring-2 focus:ring-brand/30"
                        />
                      )}
                      <input
                        value={r.description}
                        onChange={(e) => update(r.key, { description: e.target.value })}
                        placeholder="Descrição / ingredientes (opcional)"
                        className="w-full rounded border-0 bg-transparent p-1 text-xs text-zinc-500 outline-none focus:bg-white focus:ring-2 focus:ring-brand/30"
                      />
                      {r.saleDays.length > 0 && (
                        <button type="button" onClick={() => setDaysKey(r.key)} className="ml-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
                          {saleDaysLabel(r.saleDays)}
                        </button>
                      )}
                    </td>
                    {sizes.map((s) => (
                      <td key={s.id} className="px-2 py-1.5">
                        <input
                          inputMode="decimal"
                          value={r.prices[s.id] ?? ''}
                          onChange={(e) => setPrice(r.key, s.id, e.target.value)}
                          placeholder="—"
                          className="w-full rounded-md border border-zinc-200 px-2 py-1 text-right tabular-nums outline-none focus:border-brand"
                        />
                        <PromoTag value={r.promos[s.id]} price={r.prices[s.id]} />
                      </td>
                    ))}
                    <td className="px-2 text-center">
                      <Switch label={r.isAvailable ? 'Marcar como esgotado' : 'Marcar como disponível'} checked={r.isAvailable} onChange={(v) => update(r.key, { isAvailable: v })} />
                    </td>
                    <td className="whitespace-nowrap pr-2 text-right">
                      <button
                        onClick={() => setPromoKey(r.key)}
                        title="Preço promocional por tamanho"
                        className={`px-1 text-xs hover:underline ${hasPromo(r) ? 'font-medium text-emerald-700' : 'text-zinc-500 hover:text-brand'}`}
                      >
                        Promoção
                      </button>
                      <button onClick={() => setDaysKey(r.key)} title="Dias da semana em que é vendido" className="px-1 text-xs text-zinc-500 hover:text-brand hover:underline">
                        Dias
                      </button>
                      {r.id && onMove && (
                        <button
                          onClick={() => onMove({ id: r.id!, name: r.name })}
                          disabled={dirty}
                          title={dirty ? 'Salve a tabela antes de mover' : 'Mover para outra categoria'}
                          className="px-1 text-xs text-zinc-500 hover:text-brand hover:underline disabled:opacity-40 disabled:hover:no-underline"
                        >
                          Mover
                        </button>
                      )}
                      <button onClick={() => removeRow(r)} aria-label={`Excluir ${r.name || 'linha'}`} className="px-1 text-lg text-zinc-400 hover:text-red-600">
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={sizes.length + 4} className="px-3 py-6 text-center text-zinc-500">
                      <EmptyChoice labels={L} onOnlySize={startOnlySize} onChoice={() => addRow()} />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-zinc-500">Preço vazio = não é vendido nesse tamanho.</p>
          {/* com alteração pendente, a barra de salvar acompanha a rolagem (lista longa no celular) */}
          <div
            className={`mt-3 flex flex-wrap items-center gap-2 ${dirty ? 'sticky bottom-2 z-20 rounded-xl bg-amber-50 p-2 shadow-lg ring-1 ring-amber-200' : ''}`}
          >
            {!onlySize && (
              <Button variant="ghost" onClick={() => addRow()}>
                + {L.one}
              </Button>
            )}
            <Button onClick={save} disabled={saving || !dirty} className={dirty ? 'ml-auto sm:ml-0' : ''}>
              {saving ? 'Salvando…' : 'Salvar tabela'}
            </Button>
            {dirty && <span className="w-full text-xs text-amber-800 sm:w-auto">Alterações não salvas</span>}
            {ok && <span className="text-xs text-emerald-700">{ok}</span>}
          </div>
          {error && (
            <div className="mt-2">
              <Alert>{error}</Alert>
            </div>
          )}
        </section>
      )}

      {/* ---------------------------------------------- bordas e adicionais */}
      {sizes.length > 0 && <CategoryGroups category={category} sizes={sizes} optionGroups={optionGroups} onChanged={onChanged} />}

      {promoRow && (
        <PromoModal
          row={promoRow}
          sizes={sizes}
          onClose={() => setPromoKey(null)}
          onApply={(promos) => {
            update(promoRow.key, { promos });
            setPromoKey(null);
            setOk('Promoção aplicada. Clique em Salvar tabela para valer no cardápio.');
          }}
        />
      )}

      {photoRow && (
        <Modal
          title={`Foto de ${photoRow.name || one}`}
          onClose={() => setPhotoKey(null)}
          footer={<Button onClick={() => setPhotoKey(null)}>Pronto</Button>}
        >
          <div className="flex flex-col gap-3">
            {photoRow.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoRow.imageUrl} alt="" className="mx-auto aspect-square w-48 rounded-xl object-cover ring-1 ring-zinc-200" />
            )}
            <ImageField value={photoRow.imageUrl} onChange={(v) => update(photoRow.key, { imageUrl: v })} showPreview={false} />
            <p className="text-xs text-zinc-500">Depois clique em Salvar tabela para gravar.</p>
          </div>
        </Modal>
      )}

      {daysRow && (
        <Modal title={daysRow.name ? `Dias de venda: ${daysRow.name}` : 'Dias de venda'} onClose={() => setDaysKey(null)} footer={<Button onClick={() => setDaysKey(null)}>Pronto</Button>}>
          <div className="flex flex-col gap-3">
            <SaleDaysField value={daysRow.saleDays} onChange={(saleDays) => update(daysRow.key, { saleDays })} />
            <p className="text-xs text-zinc-500">Depois clique em Salvar tabela para gravar.</p>
          </div>
        </Modal>
      )}

      {pasting && (
        <PasteModal
          sizes={sizes}
          choice={L}
          onClose={() => setPasting(false)}
          onApply={(parsed) => {
            setRows((current) => {
              const next = [...current];
              for (const p of parsed) {
                const existing = next.find((r) => r.name.trim().toLowerCase() === p.name.toLowerCase());
                if (existing) Object.assign(existing, { prices: { ...existing.prices, ...p.prices } });
                else next.push({ key: k(), name: p.name, description: p.description, imageUrl: '', isAvailable: true, saleDays: [], prices: p.prices, promos: {} });
              }
              return next.map((r) => ({ ...r }));
            });
            setDirty(true);
            setPasting(false);
            setOk(`${parsed.length} linha(s) colada(s). Confira e clique em Salvar tabela.`);
          }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ tamanhos

/** Tabela vazia: o item só muda de tamanho ou também tem sabores? */
function EmptyChoice({ labels, onOnlySize, onChoice }: { labels: ReturnType<typeof sizedLabels>; onOnlySize: () => void; onChoice: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <span>O que muda de um pedido para outro?</span>
      <div className="flex flex-wrap justify-center gap-2">
        {!labels.mixes && (
          <Button variant="ghost" onClick={onOnlySize}>
            Só o tamanho
          </Button>
        )}
        <Button variant="ghost" onClick={onChoice}>
          Tamanho e {labels.one.toLowerCase()}
        </Button>
      </div>
    </div>
  );
}

/** "promo R$ 49,90" em verde embaixo do preço do tamanho */
function PromoTag({ value, price }: { value?: string; price?: string }) {
  if (!value?.trim() || !price?.trim()) return null;
  return <span className="mt-0.5 block text-right text-[11px] font-medium text-emerald-700">promo {formatBRL(parseBRL(value))}</span>;
}

/** Preço promocional de um sabor em cada tamanho. Vale depois de "Salvar tabela". */
function PromoModal({ row, sizes, onClose, onApply }: { row: FlavorRow; sizes: PizzaSize[]; onClose: () => void; onApply: (promos: Record<string, string>) => void }) {
  const sold = sizes.filter((s) => row.prices[s.id]?.trim());
  const [promos, setPromos] = useState<Record<string, string>>(() => Object.fromEntries(sold.map((s) => [s.id, row.promos[s.id] ?? ''])));
  const [error, setError] = useState('');

  function apply() {
    for (const s of sold) {
      const v = promos[s.id]?.trim();
      if (!v) continue;
      const promo = parseBRL(v);
      if (!Number.isFinite(promo) || promo < 0) return setError(`Preço promocional inválido em ${s.name}`);
      if (promo >= parseBRL(row.prices[s.id])) return setError(`A promoção de ${s.name} precisa ser menor que o preço normal (${formatBRL(parseBRL(row.prices[s.id]))})`);
    }
    onApply(Object.fromEntries(sold.map((s) => [s.id, promos[s.id]?.trim() ?? ''])));
  }

  return (
    <Modal
      title={`Promoção · ${row.name || 'sem nome'}`}
      onClose={onClose}
      footer={
        <>
          {hasPromo(row) && (
            <Button variant="danger" className="mr-auto" onClick={() => onApply({})}>
              Tirar promoção
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={apply} disabled={!sold.length}>
            Aplicar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-zinc-600">
          Informe o preço promocional dos tamanhos em promoção. No cardápio o preço normal aparece riscado e o cliente paga o promocional. Deixe vazio o tamanho
          sem promoção.
        </p>
        {sold.length === 0 ? (
          <p className="text-sm text-zinc-500">Informe o preço normal de pelo menos um tamanho primeiro.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            {sold.map((s) => (
              <label key={s.id} className="flex flex-col gap-1 text-sm">
                <span className="font-medium">{s.name}</span>
                <span className="text-xs text-zinc-500">normal {formatBRL(parseBRL(row.prices[s.id]))}</span>
                <Input
                  inputMode="decimal"
                  placeholder="sem promoção"
                  value={promos[s.id] ?? ''}
                  onChange={(e) => setPromos((p) => ({ ...p, [s.id]: e.target.value }))}
                  className="text-right"
                />
              </label>
            ))}
          </div>
        )}
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  );
}

function SizesEditor({
  categoryId,
  sizes,
  choice,
  onPreset,
  onCancel,
  onSaved,
}: {
  categoryId: string;
  sizes: PizzaSize[];
  choice: ReturnType<typeof sizedLabels>;
  onPreset: (preset: (typeof SIZE_PRESETS)[number]) => void;
  onCancel?: () => void;
  onSaved: () => void;
}) {
  const [rows, setRows] = useState<SizeRow[]>(() =>
    sizes.length ? sizes.map((s) => ({ key: s.id, id: s.id, name: s.name, slices: s.slices ? String(s.slices) : '', maxFlavors: s.maxFlavors })) : [],
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key: string, patch: Partial<SizeRow>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function save() {
    setError('');
    const filled = rows.filter((r) => r.name.trim());
    if (!filled.length) return setError('Cadastre pelo menos um tamanho');
    const removed = sizes.filter((s) => !filled.some((r) => r.id === s.id));
    if (removed.length && !confirm(`Remover ${removed.map((s) => s.name).join(', ')}? Os preços desse tamanho serão apagados.`)) return;
    setSaving(true);
    try {
      await api(`/categories/${categoryId}/sizes`, {
        method: 'PUT',
        json: {
          sizes: filled.map((r) => ({ ...(r.id ? { id: r.id } : {}), name: r.name.trim(), slices: r.slices ? Number(r.slices) : null, maxFlavors: r.maxFlavors })),
        },
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl bg-zinc-50 p-3">
      {rows.length === 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-zinc-600">
          Comece pelos tamanhos que você vende. Modelos prontos:
          {SIZE_PRESETS.map((p) => (
            <Button
              key={p.label}
              variant="ghost"
              className="py-1 text-xs"
              onClick={() => {
                setRows(p.sizes.map((s) => ({ ...s, key: k() })));
                onPreset(p);
              }}
            >
              {p.label}
            </Button>
          ))}
        </div>
      )}
      {rows.length > 0 && (
        <table className="mb-2 w-full text-sm">
          <thead className="text-left text-xs text-zinc-500">
            <tr>
              <th className="pb-1 font-medium">Tamanho</th>
              <th className="w-24 pb-1 font-medium">Fatias (opcional)</th>
              <th className="w-40 pb-1 font-medium">{choice.many} por item</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="py-1 pr-2">
                  <Input value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} placeholder="ex.: Grande" className="w-full py-1" />
                </td>
                <td className="py-1 pr-2">
                  <Input type="number" min={1} value={r.slices} onChange={(e) => set(r.key, { slices: e.target.value })} className="w-full py-1" />
                </td>
                <td className="py-1 pr-2">
                  <select
                    value={r.maxFlavors}
                    onChange={(e) => set(r.key, { maxFlavors: Number(e.target.value) })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm"
                  >
                    <option value={1}>{choice.count(1)}</option>
                    <option value={2}>{choice.count(2)} (meio a meio)</option>
                    <option value={3}>{choice.count(3)}</option>
                    <option value={4}>{choice.count(4)}</option>
                  </select>
                </td>
                <td>
                  <button onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))} aria-label="Remover tamanho" className="px-1 text-lg text-zinc-400 hover:text-red-600">
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" className="py-1 text-xs" onClick={() => setRows((r) => [...r, { key: k(), name: '', slices: '', maxFlavors: 1 }])}>
          + Tamanho
        </Button>
        <Button className="py-1 text-xs" onClick={save} disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar tamanhos'}
        </Button>
        {onCancel && (
          <Button variant="ghost" className="py-1 text-xs" onClick={onCancel}>
            Cancelar
          </Button>
        )}
      </div>
      {error && (
        <div className="mt-2">
          <Alert>{error}</Alert>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------ colar do Excel

function PasteModal({
  sizes,
  choice,
  onClose,
  onApply,
}: {
  sizes: PizzaSize[];
  choice: ReturnType<typeof sizedLabels>;
  onClose: () => void;
  onApply: (rows: { name: string; description: string; prices: Record<string, string> }[]) => void;
}) {
  const [text, setText] = useState('');
  const parsed = useMemo(
    () =>
      text
        .split(/\r?\n/)
        .map((l) => l.split(/\t|;/).map((c) => c.trim()))
        .filter((c) => c[0])
        .map((cells) => {
          const [name, ...rest] = cells;
          // descrição opcional: se a 2ª coluna não for número, é a descrição
          const hasDescription = rest.length > sizes.length || (rest[0] && !/^[\d.,R$\s]+$/.test(rest[0]));
          const description = hasDescription ? rest.shift() ?? '' : '';
          return {
            name,
            description,
            prices: Object.fromEntries(sizes.map((s, i) => [s.id, rest[i] ? centsToInput(parseBRL(rest[i])) : ''])),
          };
        }),
    [text, sizes],
  );

  return (
    <Modal
      title={`Colar ${choice.many.toLowerCase()} do Excel`}
      wide
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => onApply(parsed)} disabled={!parsed.length}>
            Adicionar {parsed.length || ''} linha(s) à tabela
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-zinc-600">
          Copie as linhas da sua planilha e cole abaixo: <strong>uma linha por {choice.one.toLowerCase()}</strong>, com o nome na primeira coluna e os preços nas
          seguintes, na ordem <strong>{sizes.map((s) => s.name).join(', ')}</strong>. Uma coluna de descrição logo depois do nome é opcional.
          Linha com o mesmo nome de um já cadastrado tem os preços atualizados.
        </p>
        <Textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-h-40 font-mono text-xs"
          placeholder={`Calabresa\t39,90\t49,90\t59,90\nMussarela\t37,90\t47,90\t57,90\nPortuguesa\tPresunto, ovo, cebola\t42,90\t52,90\t62,90`}
        />
        {parsed.length > 0 && (
          <div className="max-h-56 overflow-auto rounded-lg ring-1 ring-zinc-200">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-zinc-50 text-left text-zinc-500">
                <tr>
                  <th className="px-2 py-1">{choice.one}</th>
                  {sizes.map((s) => (
                    <th key={s.id} className="px-2 py-1 text-right">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {parsed.map((p, i) => (
                  <tr key={i}>
                    <td className="px-2 py-1">
                      {p.name}
                      {p.description && <span className="block text-zinc-400">{p.description}</span>}
                    </td>
                    {sizes.map((s) => (
                      <td key={s.id} className="px-2 py-1 text-right tabular-nums">
                        {p.prices[s.id] ? formatBRL(parseBRL(p.prices[s.id])) : '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ------------------------------------------------- bordas e adicionais

function CategoryGroups({
  category,
  sizes,
  optionGroups,
  onChanged,
}: {
  category: Category;
  sizes: PizzaSize[];
  optionGroups: OptionGroup[];
  onChanged: () => Promise<unknown> | void;
}) {
  const [selected, setSelected] = useState<string[]>(category.categoryGroupIds ?? []);
  const [prices, setPrices] = useState<Record<string, Record<string, string>>>(() =>
    Object.fromEntries(
      Object.entries(category.optionSizePrices ?? {}).map(([oid, bySize]) => [oid, Object.fromEntries(Object.entries(bySize).map(([sid, c]) => [sid, centsToInput(c)]))]),
    ),
  );
  const [msg, setMsg] = useState({ error: '', ok: '' });
  const [saving, setSaving] = useState(false);

  const linked = optionGroups.filter((g) => (category.categoryGroupIds ?? []).includes(g.id));
  const groupsChanged = JSON.stringify([...selected].sort()) !== JSON.stringify([...(category.categoryGroupIds ?? [])].sort());

  async function saveGroups() {
    setSaving(true);
    setMsg({ error: '', ok: '' });
    try {
      await api(`/categories/${category.id}/option-groups`, { method: 'PUT', json: { groupIds: selected } });
      await onChanged();
      setMsg({ error: '', ok: 'Complementos da categoria salvos.' });
    } catch (e) {
      setMsg({ error: (e as Error).message, ok: '' });
    } finally {
      setSaving(false);
    }
  }

  async function savePrices() {
    setSaving(true);
    setMsg({ error: '', ok: '' });
    try {
      const list = linked.flatMap((g) =>
        g.options.flatMap((o) =>
          sizes.map((s) => {
            const v = prices[o.id]?.[s.id]?.trim();
            return { optionId: o.id, sizeId: s.id, priceCents: v ? parseBRL(v) : null };
          }),
        ),
      );
      await api(`/categories/${category.id}/option-prices`, { method: 'PUT', json: { prices: list } });
      await onChanged();
      setMsg({ error: '', ok: 'Preços por tamanho salvos.' });
    } catch (e) {
      setMsg({ error: (e as Error).message, ok: '' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <h4 className="mb-1 text-sm font-semibold text-zinc-700">Complementos da categoria</h4>
      <p className="mb-2 text-xs text-zinc-500">
        Valem para todos os itens desta categoria (ex.: borda da pizza, coberturas do açaí). Crie os grupos na aba Complementos.
      </p>
      {optionGroups.length === 0 ? (
        <p className="text-sm text-zinc-400">Nenhum grupo de complementos cadastrado.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {optionGroups.map((g) => (
            <label key={g.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={selected.includes(g.id)}
                onChange={(e) => setSelected((s) => (e.target.checked ? [...s, g.id] : s.filter((x) => x !== g.id)))}
                className="h-4 w-4 accent-[var(--brand-primary)]"
              />
              {g.name}
            </label>
          ))}
          {groupsChanged && (
            <Button className="py-1 text-xs" onClick={saveGroups} disabled={saving}>
              Salvar complementos
            </Button>
          )}
        </div>
      )}

      {linked.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-xl ring-1 ring-zinc-200">
          <table className="w-full min-w-[460px] text-sm">
            <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
              <tr>
                <th className="px-3 py-2 font-medium">Opção</th>
                {sizes.map((s) => (
                  <th key={s.id} className="w-28 px-2 py-2 font-medium">
                    {s.name} (R$)
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {linked.flatMap((g) =>
                g.options.map((o) => (
                  <tr key={o.id}>
                    <td className="px-3 py-1.5">
                      {o.name}
                      <span className="block text-xs text-zinc-400">
                        {g.name} · padrão {formatBRL(o.priceCents)}
                      </span>
                    </td>
                    {sizes.map((s) => (
                      <td key={s.id} className="px-2 py-1.5">
                        <input
                          inputMode="decimal"
                          value={prices[o.id]?.[s.id] ?? ''}
                          onChange={(e) => setPrices((p) => ({ ...p, [o.id]: { ...p[o.id], [s.id]: e.target.value } }))}
                          placeholder={centsToInput(o.priceCents)}
                          className="w-full rounded-md border border-zinc-200 px-2 py-1 text-right tabular-nums outline-none focus:border-brand"
                        />
                      </td>
                    ))}
                  </tr>
                )),
              )}
            </tbody>
          </table>
          <div className="flex items-center gap-2 border-t border-zinc-100 p-2">
            <Button className="py-1 text-xs" onClick={savePrices} disabled={saving}>
              Salvar preços por tamanho
            </Button>
            <span className="text-xs text-zinc-500">Vazio = usa o preço padrão da opção.</span>
          </div>
        </div>
      )}
      {(msg.error || msg.ok) && (
        <div className="mt-2">
          <Alert kind={msg.error ? 'error' : 'success'}>{msg.error || msg.ok}</Alert>
        </div>
      )}
    </section>
  );
}

// ------------------------------------------- nome do item e das escolhas

/**
 * "Nome do item" (Pizza, Açaí, Refrigerante) e "como chamar as escolhas" (Sabor, Produto, Opção).
 * Quase sempre o nome é o da própria categoria: fica recolhido numa linha e só abre para quem quer mudar.
 */
function LabelsBar({ category, onlySize, onChanged }: { category: Category; onlySize: boolean; onChanged: () => Promise<unknown> | void }) {
  const [item, setItem] = useState(category.itemLabel ?? '');
  const [choice, setChoice] = useState(category.choiceLabel ?? 'Sabor');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // recarregou (ex.: modelo de tamanhos ajustou os nomes): acompanha o salvo
  const [prev, setPrev] = useState({ itemLabel: category.itemLabel, choiceLabel: category.choiceLabel });
  if (prev.itemLabel !== category.itemLabel || prev.choiceLabel !== category.choiceLabel) {
    setPrev({ itemLabel: category.itemLabel, choiceLabel: category.choiceLabel });
    setItem(category.itemLabel ?? '');
    setChoice(category.choiceLabel ?? 'Sabor');
  }

  // digitou o mesmo nome que já sairia sozinho: grava vazio, e o item continua acompanhando a categoria
  const auto = sizedLabels({ ...category, itemLabel: null }).item;
  const typed = item.trim() === auto ? '' : item.trim();
  const savedItem = category.itemLabel ?? '';
  const changed = (typed !== savedItem && item.trim() !== savedItem) || choice !== (category.choiceLabel ?? 'Sabor');
  const preview = sizedLabels({ ...category, itemLabel: item, choiceLabel: choice });
  const firstSize = category.sizes?.[0]?.name ?? 'Grande';

  async function save() {
    setSaving(true);
    setError('');
    try {
      await api(`/categories/${category.id}`, { method: 'PATCH', json: { itemLabel: typed || null, choiceLabel: choice } });
      await onChanged();
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    setItem(category.itemLabel ?? '');
    setChoice(category.choiceLabel ?? 'Sabor');
    setError('');
    setEditing(false);
  }

  if (!editing) {
    return (
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-zinc-500">
        <span>
          No pedido sai <strong className="font-medium text-zinc-700">&ldquo;{preview.item} {firstSize}&rdquo;</strong> e o cliente escolhe{' '}
          {onlySize ? 'só o tamanho' : `o tamanho e ${preview.one === 'Opção' ? 'a' : 'o'} ${preview.one.toLowerCase()}`}.
        </span>
        <button type="button" onClick={() => setEditing(true)} className="font-medium text-zinc-700 underline underline-offset-2 hover:text-zinc-900">
          Mudar nomes
        </button>
      </p>
    );
  }

  return (
    <section className="flex flex-wrap items-end gap-3 rounded-xl bg-zinc-50 p-3 text-sm">
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-zinc-600">Nome no pedido, se for outro</span>
        <Input value={item} onChange={(e) => setItem(e.target.value.slice(0, 40))} placeholder={auto} className="w-44 py-1" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-zinc-600">Como chamar as escolhas</span>
        <select value={choice} onChange={(e) => setChoice(e.target.value)} className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm">
          {CHOICE_LABELS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <p className="min-w-48 flex-1 pb-1.5 text-xs text-zinc-500">
        O cliente verá <strong>&ldquo;{preview.build}&rdquo;</strong>, o item <strong>&ldquo;{preview.item} {firstSize}&rdquo;</strong> e a lista de{' '}
        <strong>{preview.many.toLowerCase()}</strong>.
      </p>
      <div className="flex gap-2">
        <Button variant="ghost" className="py-1 text-xs" onClick={cancel} disabled={saving}>
          Cancelar
        </Button>
        <Button className="py-1 text-xs" onClick={save} disabled={saving || !changed}>
          {saving ? 'Salvando…' : 'Salvar nomes'}
        </Button>
      </div>
      {error && (
        <div className="w-full">
          <Alert>{error}</Alert>
        </div>
      )}
    </section>
  );
}
