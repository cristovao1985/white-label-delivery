'use client';

import { useState } from 'react';
import { Alert, Badge, Button, Checkbox, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { ImageField } from './image-field';
import { SaleDaysField } from './sale-days-field';
import { moveHint } from './move-modal';
import { api, centsToInput, describeGroupRule, formatBRL, parseBRL, type Category, type OptionGroup, type Product } from '@/lib/api';
import { kgPriceCents } from '@/lib/weight';

/** selos prontos; a loja também pode escrever o seu */
const BADGES = ['Promoção', 'Mais vendido', 'Novo', 'Especial da casa'];

export function ProductModal({
  storeId,
  product,
  defaultCategoryId,
  categories,
  optionGroups,
  onClose,
  onSaved,
  onDeleted,
}: {
  storeId: string;
  product?: Product;
  defaultCategoryId: string;
  categories: Category[];
  optionGroups: OptionGroup[];
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const [form, setForm] = useState({
    categoryId: product?.categoryId ?? defaultCategoryId,
    name: product?.name ?? '',
    description: product?.description ?? '',
    imageUrl: product?.imageUrl ?? '',
    price: centsToInput(product?.priceCents),
    promo: centsToInput(product?.promoPriceCents),
    // selo igual a um pronto (sem diferenciar maiúsculas) vira o pronto: "Mais Vendido" → "Mais vendido"
    badge: BADGES.find((b) => b.toLowerCase() === (product?.badge ?? '').toLowerCase()) ?? product?.badge ?? '',
    sku: product?.sku ?? '',
    serves: product?.serves ? String(product.serves) : '',
    showInCatalog: product?.showInCatalog ?? true,
    isAvailable: product?.isAvailable ?? true,
    saleDays: product?.saleDays ?? [],
    soldByWeight: product?.soldByWeight ?? false,
    openPrice: product?.openPrice ?? false,
  });
  const [groupIds, setGroupIds] = useState<string[]>(product?.optionGroupIds ?? []);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const groupById = new Map(optionGroups.map((g) => [g.id, g]));
  const available = optionGroups.filter((g) => !groupIds.includes(g.id));

  function moveGroup(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= groupIds.length) return;
    const copy = [...groupIds];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    setGroupIds(copy);
  }

  async function save() {
    setError('');
    if (!form.price) return setError('Informe o preço');
    setSaving(true);
    try {
      const body = {
        categoryId: form.categoryId,
        name: form.name.trim(),
        description: form.description.trim() || null,
        imageUrl: form.imageUrl.trim() || null,
        priceCents: parseBRL(form.price),
        promoPriceCents: form.promo ? parseBRL(form.promo) : null,
        badge: form.badge.trim() || null,
        sku: form.sku.trim() || null,
        serves: form.serves ? Number(form.serves) : null,
        showInCatalog: form.showInCatalog,
        isAvailable: form.isAvailable,
        saleDays: form.saleDays.length ? form.saleDays : null,
        soldByWeight: form.soldByWeight && !form.openPrice,
        openPrice: form.openPrice,
        optionGroupIds: groupIds,
      };
      if (product) await api(`/products/${product.id}`, { method: 'PATCH', json: body });
      else await api(`/stores/${storeId}/products`, { method: 'POST', json: body });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!product || !confirm(`Excluir o produto "${product.name}"? Pedidos antigos continuam com o nome e o preço registrados.`)) return;
    await api(`/products/${product.id}`, { method: 'DELETE' });
    onDeleted();
  }

  return (
    <Modal
      title={product ? 'Editar produto' : 'Novo produto'}
      onClose={onClose}
      footer={
        <>
          {product && (
            <Button variant="danger" className="mr-auto" onClick={remove}>
              Excluir produto
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving || !form.name.trim()}>
            {saving ? 'Salvando…' : 'Salvar produto'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {/* o essencial primeiro: nome e preço (no celular a foto não ocupa a tela) */}
        <Field label="Nome">
          <Input autoFocus value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="ex.: Pizza Calabresa" />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field
            label={form.soldByWeight ? 'Preço de 100 g (R$)' : 'Preço (R$)'}
            hint={form.soldByWeight && form.price ? `= ${formatBRL(kgPriceCents(parseBRL(form.price)))} o quilo` : undefined}
          >
            <Input inputMode="decimal" placeholder="0,00" value={form.price} onChange={(e) => set('price', e.target.value)} />
          </Field>
          <Field label={form.soldByWeight ? 'Promoção de 100 g (R$)' : 'Promoção (R$)'} hint="opcional">
            <Input inputMode="decimal" placeholder="—" value={form.promo} onChange={(e) => set('promo', e.target.value)} />
          </Field>
        </div>
        <div className="-mt-2 flex flex-col gap-1">
          <Checkbox
            label="Vendido a cada 100 g (fracionado)"
            checked={form.soldByWeight}
            onChange={(e) => setForm((f) => ({ ...f, soldByWeight: e.target.checked, openPrice: e.target.checked ? false : f.openPrice }))}
          />
          {form.soldByWeight && (
            <p className="text-xs text-zinc-500">
              O cliente escolhe de 100 em 100 g (100 g, 200 g… 1 kg) e paga o preço de 100 g vezes a quantidade. No balcão, você digita as gramas exatas. Complementos (ex.: fatiado) são cobrados uma vez por item.
            </p>
          )}
          <Checkbox
            label="Valor na hora (ex.: self-service por valor)"
            checked={form.openPrice}
            onChange={(e) => setForm((f) => ({ ...f, openPrice: e.target.checked, soldByWeight: e.target.checked ? false : f.soldByWeight }))}
          />
          {form.openPrice && (
            <p className="text-xs text-zinc-500">
              O valor é informado ao lançar o pedido no painel ou lido da comanda de papel (o valor da balança). Não aparece no cardápio online nem no totem. O preço acima fica só como referência.
            </p>
          )}
        </div>
        <Field label="Selo no cardápio" hint="Destaque no card do produto (opcional)">
          <div className="flex flex-wrap items-center gap-2">
            {['', ...BADGES].map((b) => (
              <button
                key={b || 'none'}
                type="button"
                onClick={() => set('badge', b)}
                className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${form.badge === b ? 'bg-brand text-brand-contrast ring-brand' : 'bg-white text-zinc-700 ring-zinc-300 hover:ring-zinc-500'}`}
              >
                {b || 'Sem selo'}
              </button>
            ))}
            <Input
              value={BADGES.some((b) => b.toLowerCase() === form.badge.toLowerCase()) ? '' : form.badge}
              onChange={(e) => set('badge', e.target.value.slice(0, 20))}
              placeholder="Outro texto (até 20 letras)"
              aria-label="Selo personalizado"
              className="w-48 py-1 text-sm"
            />
          </div>
        </Field>
        <Field label="Descrição">
          <Textarea
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            placeholder="Ingredientes, tamanho, detalhes que ajudam o cliente a escolher"
          />
        </Field>

        <Field label="Foto" hint="Do computador ou do celular (é reduzida automaticamente), imagem copiada ou link https://">
          <ImageField value={form.imageUrl} onChange={(v) => set('imageUrl', v)} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Categoria" className="sm:col-span-2">
            <Select value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            {product && moveHint(categories.find((c) => c.id === product.categoryId), categories.find((c) => c.id === form.categoryId)) && (
              <span className="text-xs text-amber-800">
                {moveHint(categories.find((c) => c.id === product.categoryId), categories.find((c) => c.id === form.categoryId))}
              </span>
            )}
          </Field>
          <Field label="Código / SKU" hint="opcional, para PDV ou marketplaces">
            <Input value={form.sku} onChange={(e) => set('sku', e.target.value)} />
          </Field>
          <Field label="Serve (pessoas)" hint="opcional">
            <Input type="number" min={1} value={form.serves} onChange={(e) => set('serves', e.target.value)} />
          </Field>
        </div>

        <div className="flex flex-wrap gap-6">
          <Checkbox label="Mostrar no catálogo online" checked={form.showInCatalog} onChange={(e) => set('showInCatalog', e.target.checked)} />
          <Checkbox label="Disponível (desmarque se esgotou)" checked={form.isAvailable} onChange={(e) => set('isAvailable', e.target.checked)} />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-zinc-700">Dias de venda</span>
          <SaleDaysField value={form.saleDays} onChange={(v) => set('saleDays', v)} />
        </div>

        <section className="rounded-xl border border-zinc-200 p-4">
          <h3 className="mb-1 font-medium">Complementos</h3>
          <p className="mb-3 text-sm text-zinc-500">
            Grupos que o cliente vê ao escolher este produto, nesta ordem. Crie e edite grupos na aba Complementos.
          </p>
          <ul className="mb-3 flex flex-col gap-2">
            {groupIds.map((id, i) => {
              const g = groupById.get(id);
              if (!g) return null;
              return (
                <li key={id} className="flex items-center gap-3 rounded-lg bg-zinc-50 px-3 py-2 text-sm">
                  <span className="font-medium">{g.name}</span>
                  <Badge tone={g.minSelect > 0 ? 'amber' : 'zinc'}>{describeGroupRule(g)}</Badge>
                  <span className="truncate text-zinc-500">{g.options.map((o) => o.name).join(', ')}</span>
                  <span className="ml-auto flex shrink-0 text-zinc-400">
                    <button type="button" aria-label="Subir" onClick={() => moveGroup(i, -1)} className="px-1 hover:text-zinc-800">
                      ↑
                    </button>
                    <button type="button" aria-label="Descer" onClick={() => moveGroup(i, 1)} className="px-1 hover:text-zinc-800">
                      ↓
                    </button>
                    <button
                      type="button"
                      aria-label="Remover grupo do produto"
                      onClick={() => setGroupIds((x) => x.filter((y) => y !== id))}
                      className="px-1 hover:text-red-600"
                    >
                      ×
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
          {available.length > 0 ? (
            <Select value="" onChange={(e) => e.target.value && setGroupIds((x) => [...x, e.target.value])} className="w-full">
              <option value="">+ Adicionar grupo de complementos…</option>
              {available.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({describeGroupRule(g)})
                </option>
              ))}
            </Select>
          ) : (
            optionGroups.length === 0 && <p className="text-sm text-zinc-400">Nenhum grupo cadastrado ainda.</p>
          )}
        </section>

        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}
