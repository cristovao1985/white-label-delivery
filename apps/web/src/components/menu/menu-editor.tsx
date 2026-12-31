'use client';

import { Search } from 'lucide-react';
import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { Alert, Badge, Button, Card, Input, Modal, Switch } from '@/components/ui';
import { ImageField } from './image-field';
import { api, describeGroupRule, formatBRL, type Category, type Menu, type OptionGroup, type Product } from '@/lib/api';
import { OptionGroupModal } from './option-group-modal';
import { CategoryGroupsModal } from './category-groups-modal';
import { MoveModal } from './move-modal';
import { PizzaEditor } from './pizza-editor';
import { sizedLabels } from '@/lib/sized';
import { hasWords } from '@/lib/text';
import { ActionsMenu } from './actions-menu';
import { STATION_LABEL, type CategoryStation } from '@/lib/kitchen';
import { ProductModal } from './product-modal';
import { saleDaysLabel } from '@/lib/sale-days';

type ProductModalState = { product?: Product; categoryId: string } | null;
type GroupModalState = { group?: OptionGroup } | null;

function swap<T>(list: T[], i: number, j: number) {
  if (j < 0 || j >= list.length) return null;
  const copy = [...list];
  [copy[i], copy[j]] = [copy[j], copy[i]];
  return copy;
}

export function MenuEditor({ storeId }: { storeId: string }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [view, setView] = useState<'produtos' | 'complementos'>('produtos');
  const [error, setError] = useState('');
  const [productModal, setProductModal] = useState<ProductModalState>(null);
  /** produto ou sabor sendo movido para outra categoria */
  const [moving, setMoving] = useState<{ id: string; name: string; categoryId: string } | null>(null);
  const [groupModal, setGroupModal] = useState<GroupModalState>(null);
  /** categoria com a janela de foto aberta */
  const [photoOf, setPhotoOf] = useState<Category | null>(null);
  /** categoria com a janela de complementos aberta */
  const [groupsOf, setGroupsOf] = useState<string | null>(null);
  /** busca de produtos (e sabores) na aba Produtos */
  const [search, setSearch] = useState('');
  const [newCategory, setNewCategory] = useState('');
  /** "+ Sabor" no cabeçalho: avisa o editor da categoria de pizza para criar uma linha */
  const [addFlavor, setAddFlavor] = useState<Record<string, number>>({});
  const [newCategoryKind, setNewCategoryKind] = useState<'standard' | 'pizza'>('standard');
  /** categorias abertas/fechadas pelo lojista (id -> aberta) */
  const [open, setOpen] = useState<Record<string, boolean>>({});
  /** tela de celular (até 640 px) */
  const narrow = useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia('(max-width: 639px)');
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia('(max-width: 639px)').matches,
    () => false,
  );

  const reload = useCallback(
    () =>
      api<Menu>(`/stores/${storeId}/menu`)
        .then(setMenu)
        .catch((e) => setError(e.message)),
    [storeId],
  );

  useEffect(() => {
    reload();
  }, [reload]);

  /** Executa uma ação e mostra o erro, se houver. */
  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
      reload();
    }
  };

  if (!menu) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando cardápio…</p>;

  // ------------------------------------------------------------- categorias

  const addCategory = (e: FormEvent) => {
    e.preventDefault();
    if (!newCategory.trim()) return;
    run(async () => {
      await api(`/stores/${storeId}/categories`, {
        method: 'POST',
        json: { name: newCategory.trim(), kind: newCategoryKind },
      });
      setNewCategory('');
      await reload();
    });
  };

  const moveCategory = (i: number, d: -1 | 1) => {
    const list = swap(menu.categories, i, i + d);
    if (!list) return;
    setMenu({ ...menu, categories: list });
    run(() =>
      api(`/stores/${storeId}/categories/order`, {
        method: 'PUT',
        json: { ids: list.map((c) => c.id) },
        notify: 'Ordem das categorias salva',
      }),
    );
  };

  const patchCategory = (c: Category, patch: Partial<Pick<Category, 'name' | 'isActive' | 'imageUrl' | 'kitchenStation'>>) => {
    setMenu({
      ...menu,
      categories: menu.categories.map((x) => (x.id === c.id ? { ...x, ...patch } : x)),
    });
    run(() => api(`/categories/${c.id}`, { method: 'PATCH', json: patch }));
  };

  const renameCategory = (c: Category) => {
    const name = prompt('Nome da categoria', c.name)?.trim();
    if (name && name !== c.name) patchCategory(c, { name });
  };

  const deleteCategory = (c: Category) => {
    if (!confirm(`Excluir a categoria "${c.name}"?`)) return;
    run(async () => {
      await api(`/categories/${c.id}`, { method: 'DELETE' });
      await reload();
    });
  };

  // --------------------------------------------------------------- produtos

  const setAvailable = (p: Product, isAvailable: boolean) => {
    setMenu({
      ...menu,
      categories: menu.categories.map((c) => ({
        ...c,
        products: c.products.map((x) => (x.id === p.id ? { ...x, isAvailable } : x)),
      })),
    });
    run(() =>
      api(`/products/${p.id}/available`, {
        method: 'PUT',
        json: { isAvailable },
        notify: isAvailable ? 'Produto disponível' : 'Produto marcado como esgotado',
      }),
    );
  };

  // ------------------------------------------------------------------ grupos

  const deleteGroup = (g: OptionGroup) => {
    const usage = g.productCount ? ` Ele será removido de ${g.productCount} produto(s).` : '';
    if (!confirm(`Excluir o grupo "${g.name}"?${usage}`)) return;
    run(async () => {
      await api(`/option-groups/${g.id}`, { method: 'DELETE' });
      await reload();
    });
  };

  const totalProducts = menu.categories.reduce((n, c) => n + c.products.length, 0);
  const term = search.trim();
  /** produtos da categoria que batem com a busca; se só o nome da categoria bate, todos eles */
  const matches = (c: Category) => {
    const hits = c.products.filter((p) => hasWords(p.name, term));
    return hits.length || !hasWords(c.name, term) ? hits : c.products;
  };
  const found = new Map(menu.categories.map((c) => [c.id, new Set(matches(c).map((p) => p.id))]));
  const shown = (c: Category) => !term || found.get(c.id)!.size > 0 || hasWords(c.name, term);
  const foundCount = menu.categories.reduce((n, c) => n + found.get(c.id)!.size, 0);
  /** buscando: o que achou fica aberto. Senão: escolha do lojista; no celular as categorias com tamanhos começam fechadas (tabela longa) */
  const isOpen = (c: Category) => !!term || (open[c.id] ?? !(c.kind === 'pizza' && narrow));
  const goTo = (c: Category) => {
    setOpen((o) => ({ ...o, [c.id]: true }));
    requestAnimationFrame(() => document.getElementById(`cat-${c.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        {(
          [
            ['produtos', 'Produtos', totalProducts],
            ['complementos', 'Complementos', menu.optionGroups.length],
          ] as const
        ).map(([id, label, n]) => (
          <button
            key={id}
            onClick={() => setView(id)}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm ${view === id ? 'bg-selected text-selected-contrast' : 'bg-white text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-50'}`}
          >
            {label} <span className="opacity-70">{n}</span>
          </button>
        ))}
        {view === 'complementos' && (
          <Button className="ml-auto whitespace-nowrap px-3" onClick={() => setGroupModal({})}>
            + Grupo
          </Button>
        )}
      </div>

      <Alert>{error}</Alert>

      {view === 'produtos' && (
        <>
          {/* nova categoria: no celular em duas linhas (o tipo tem nome curto) */}
          <form onSubmit={addCategory} className="flex flex-col gap-2 rounded-xl bg-white p-3 shadow-sm ring-1 ring-zinc-200 sm:flex-row">
            <Input
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder={menu.categories.length ? 'Nova categoria, ex.: Sobremesas' : 'Primeira categoria, ex.: Pizzas'}
              className="min-w-0 sm:flex-1"
              aria-label="Nome da nova categoria"
            />
            <div className="flex gap-2">
              <select
                value={newCategoryKind}
                onChange={(e) => setNewCategoryKind(e.target.value as 'standard' | 'pizza')}
                aria-label="Tipo da categoria"
                title="Tamanhos e sabores: pizza, açaí, sorvete, bebidas…"
                className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2 py-2 text-sm"
              >
                <option value="standard">Produtos comuns</option>
                <option value="pizza">Tamanhos e sabores</option>
              </select>
              <Button disabled={!newCategory.trim()} className="shrink-0">
                + Categoria
              </Button>
            </div>
          </form>

          {/* atalhos: pular direto para uma categoria */}
          {totalProducts > 0 && (
            <div className="sticky top-14 z-20 -mx-4 flex flex-col gap-2 bg-zinc-50/95 px-4 py-2 backdrop-blur md:top-0 md:mx-0 md:px-0">
              <div className="flex items-center gap-3">
                <div className="relative min-w-0 flex-1 sm:max-w-md">
                  <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <Input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
                    placeholder="Buscar produto ou categoria…"
                    aria-label="Buscar produto ou categoria"
                    className="w-full pl-9!"
                  />
                </div>
                {term && <span className="shrink-0 text-sm text-zinc-600">{foundCount === 0 ? 'Nada encontrado' : `${foundCount} ${foundCount === 1 ? 'produto' : 'produtos'}`}</span>}
              </div>
            {menu.categories.length > 1 && !term && (
            <nav aria-label="Categorias" className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
              {menu.categories.map((c) => (
                <button
                  key={c.id}
                  onClick={() => goTo(c)}
                  className="shrink-0 whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 ring-1 ring-zinc-200 hover:ring-zinc-400"
                >
                  {c.name}
                </button>
              ))}
            </nav>
            )}
            </div>
          )}

          {menu.categories.map((c, ci) => {
            const opened = isOpen(c);
            return (
              // fora da busca só esconde: o editor de sabores não perde preço ainda não salvo
              <div key={c.id} className={shown(c) ? '' : 'hidden'}>
              <Card>
                <div id={`cat-${c.id}`} className="scroll-mt-40" />
                <header className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${opened ? 'mb-3' : ''}`}>
                  <button onClick={() => setOpen((o) => ({ ...o, [c.id]: !opened }))} aria-expanded={opened} className="flex min-w-0 items-center gap-2 text-left">
                    <span className={`text-zinc-400 transition ${opened ? 'rotate-90' : ''}`} aria-hidden>
                      ▸
                    </span>
                    {c.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.imageUrl} alt="" className="h-7 w-7 shrink-0 rounded-md object-cover ring-1 ring-zinc-200" />
                    )}
                    <h3 className={`text-base font-semibold ${c.isActive ? '' : 'text-zinc-400'}`}>{c.name}</h3>
                    <span className="text-xs text-zinc-400">{c.products.length}</span>
                  </button>
                  {c.kind === 'pizza' && <Badge tone="brand">Com tamanhos</Badge>}
                  {!c.isActive && <Badge>Oculta no catálogo</Badge>}
                  <span className="ml-auto flex max-w-full min-w-0 items-center gap-1 text-sm text-zinc-400">
                    {c.kind === 'pizza' ? (
                      <Button
                        className="shrink-0 whitespace-nowrap px-2.5 py-1 text-xs"
                        onClick={() => {
                          setOpen((o) => ({ ...o, [c.id]: true }));
                          setAddFlavor((a) => ({ ...a, [c.id]: (a[c.id] ?? 0) + 1 }));
                        }}
                      >
                        + {sizedLabels(c).one}
                      </Button>
                    ) : (
                      <Button className="shrink-0 whitespace-nowrap px-2.5 py-1 text-xs" onClick={() => setProductModal({ categoryId: c.id })}>
                        + Produto
                      </Button>
                    )}
                    <select
                      aria-label={`Setor de preparo da categoria ${c.name}`}
                      title="Onde os itens desta categoria são preparados: vale para a impressora e para o monitor da cozinha"
                      value={c.kitchenStation ?? 'kitchen'}
                      onChange={(e) => patchCategory(c, { kitchenStation: e.target.value as CategoryStation })}
                      className="min-w-0 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-600"
                    >
                      {(Object.keys(STATION_LABEL) as CategoryStation[]).map((s) => (
                        <option key={s} value={s}>
                          {s === 'none' ? 'Não vai para a cozinha' : `Preparo: ${STATION_LABEL[s]}`}
                        </option>
                      ))}
                    </select>
                    <Switch label={c.isActive ? 'Ocultar categoria' : 'Mostrar categoria'} checked={c.isActive} onChange={(v) => patchCategory(c, { isActive: v })} />
                    <ActionsMenu
                      label={`Ações da categoria ${c.name}`}
                      actions={[
                        !term && ci > 0 && { label: 'Subir', onClick: () => moveCategory(ci, -1) },
                        !term && ci < menu.categories.length - 1 && { label: 'Descer', onClick: () => moveCategory(ci, 1) },
                        { label: 'Renomear', onClick: () => renameCategory(c) },
                        c.kind !== 'pizza' && { label: 'Complementos de todos', onClick: () => setGroupsOf(c.id) },
                        { label: c.imageUrl ? 'Trocar foto da categoria' : 'Foto da categoria', onClick: () => setPhotoOf(c) },
                        { label: 'Excluir', onClick: () => deleteCategory(c), danger: true },
                      ]}
                    />
                  </span>
                </header>

                {/* fechada só esconde: o editor de sabores continua montado (não perde preço ainda não salvo) */}
                <div className={opened ? '' : 'hidden'}>
                  {c.kind === 'pizza' ? (
                    <PizzaEditor
                      category={c}
                      optionGroups={menu.optionGroups}
                      onChanged={reload}
                      addSignal={addFlavor[c.id] ?? 0}
                      onMove={(p) => setMoving({ ...p, categoryId: c.id })}
                    />
                  ) : (
                    <>
                      <ul className="divide-y divide-zinc-100">
                        {c.products.map((p) => (
                          <li key={p.id} className={`items-center gap-3 py-3 ${term && !found.get(c.id)!.has(p.id) ? 'hidden' : 'flex'}`}>
                            <div className="hidden h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-100 sm:block">
                              {p.imageUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={p.imageUrl} alt="" className="h-full w-full object-cover" />
                              )}
                            </div>
                            <button onClick={() => setProductModal({ product: p, categoryId: c.id })} className="min-w-0 flex-1 text-left">
                              <span className={`block truncate font-medium ${p.isAvailable ? '' : 'text-zinc-400'}`}>{p.name}</span>
                              {(!p.isAvailable || !!p.saleDays?.length || !p.showInCatalog || p.optionGroupIds.length > 0 || p.badge || p.soldByWeight) && (
                                <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                  {!p.isAvailable && <Badge tone="red">Esgotado</Badge>}
                                  {!!p.saleDays?.length && <Badge tone="amber">{saleDaysLabel(p.saleDays)}</Badge>}
                                  {!p.showInCatalog && <Badge>Fora do catálogo</Badge>}
                                  {p.soldByWeight && <Badge tone="brand">A cada 100 g</Badge>}
                                  {p.badge && <Badge tone="amber">{p.badge}</Badge>}
                                  {p.optionGroupIds.length > 0 && (
                                    <Badge tone="brand">
                                      {p.optionGroupIds.length} {p.optionGroupIds.length === 1 ? 'complemento' : 'complementos'}
                                    </Badge>
                                  )}
                                </span>
                              )}
                              {p.description && <span className="block truncate text-sm text-zinc-500">{p.description}</span>}
                            </button>
                            <span className="shrink-0 text-right text-sm">
                              {p.promoPriceCents != null ? (
                                <>
                                  <span className="block text-xs text-zinc-400 line-through">{formatBRL(p.priceCents)}</span>
                                  <span className="font-medium text-emerald-700">{formatBRL(p.promoPriceCents)}</span>
                                </>
                              ) : (
                                <span className="font-medium">{formatBRL(p.priceCents)}</span>
                              )}
                              {p.soldByWeight && <span className="block text-xs text-zinc-500">/ 100 g</span>}
                            </span>
                            <Switch label={p.isAvailable ? 'Marcar como esgotado' : 'Marcar como disponível'} checked={p.isAvailable} onChange={(v) => setAvailable(p, v)} />
                            <ActionsMenu
                              label={`Ações de ${p.name}`}
                              actions={[
                                { label: 'Editar', onClick: () => setProductModal({ product: p, categoryId: c.id }) },
                                { label: 'Mover para outra categoria', onClick: () => setMoving({ id: p.id, name: p.name, categoryId: c.id }) },
                              ]}
                            />
                          </li>
                        ))}
                      </ul>
                      {c.products.length === 0 && (
                        <button
                          onClick={() => setProductModal({ categoryId: c.id })}
                          className="w-full rounded-lg border border-dashed border-zinc-300 py-4 text-sm text-zinc-500 hover:border-brand hover:text-zinc-800"
                        >
                          Nenhum produto nesta categoria. Toque para adicionar o primeiro.
                        </button>
                      )}
                    </>
                  )}
                </div>
              </Card>
              </div>
            );
          })}
        </>
      )}

      {view === 'complementos' && (
        <div className="grid gap-3 lg:grid-cols-2">
          {menu.optionGroups.map((g) => (
            <Card key={g.id}>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{g.name}</h3>
                  <Badge tone={g.minSelect > 0 ? 'amber' : 'zinc'}>{describeGroupRule(g)}</Badge>
                </div>
                <ul className="text-sm text-zinc-600">
                  {g.options.map((o) => (
                    <li key={o.id} className={`flex justify-between ${o.isAvailable ? '' : 'text-zinc-400 line-through'}`}>
                      <span>
                        {o.name}
                        {o.maxQuantity > 1 && <span className="text-zinc-400"> (até {o.maxQuantity}x)</span>}
                      </span>
                      <span>{o.priceCents ? `+ ${formatBRL(o.priceCents)}` : 'grátis'}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-xs text-zinc-400">
                    {g.productCount ? `Usado em ${g.productCount} produto(s)` : 'Ainda não usado em produtos'}
                  </span>
                  <Button variant="ghost" className="ml-auto py-1" onClick={() => setGroupModal({ group: g })}>
                    Editar
                  </Button>
                  <Button variant="danger" className="py-1" onClick={() => deleteGroup(g)}>
                    Excluir
                  </Button>
                </div>
              </div>
            </Card>
          ))}
          {menu.optionGroups.length === 0 && (
            <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500 lg:col-span-2">
              Grupos de complementos são as escolhas do produto: tamanho, sabores, adicionais, ponto da carne.
              <br />
              Crie um grupo e depois vincule aos produtos.
            </div>
          )}
        </div>
      )}

      {groupsOf && menu.categories.some((c) => c.id === groupsOf) && (
        <CategoryGroupsModal
          category={menu.categories.find((c) => c.id === groupsOf)!}
          optionGroups={menu.optionGroups}
          onClose={() => setGroupsOf(null)}
          onChanged={reload}
        />
      )}
      {photoOf && (
        <CategoryPhotoModal
          category={photoOf}
          onClose={() => setPhotoOf(null)}
          onSave={(imageUrl) => {
            patchCategory(photoOf, { imageUrl });
            setPhotoOf(null);
          }}
        />
      )}
      {moving && (
        <MoveModal
          productId={moving.id}
          productName={moving.name}
          currentCategoryId={moving.categoryId}
          categories={menu.categories}
          onClose={() => setMoving(null)}
          onMoved={() => {
            setMoving(null);
            reload();
          }}
        />
      )}

      {productModal && (
        <ProductModal
          storeId={storeId}
          product={productModal.product}
          defaultCategoryId={productModal.categoryId}
          categories={menu.categories}
          optionGroups={menu.optionGroups}
          onClose={() => setProductModal(null)}
          onSaved={() => {
            setProductModal(null);
            reload();
          }}
          onDeleted={() => {
            setProductModal(null);
            reload();
          }}
        />
      )}
      {groupModal && (
        <OptionGroupModal
          storeId={storeId}
          group={groupModal.group}
          onClose={() => setGroupModal(null)}
          onSaved={() => {
            setGroupModal(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

/** Foto da categoria: aparece no cartão da grade do cardápio. Sem foto, a grade usa a do primeiro produto. */
function CategoryPhotoModal({ category, onClose, onSave }: { category: Category; onClose: () => void; onSave: (imageUrl: string | null) => void }) {
  const [value, setValue] = useState(category.imageUrl ?? '');
  const fallback = category.products.find((p) => p.imageUrl)?.imageUrl;
  return (
    <Modal
      title={`Foto da categoria · ${category.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => onSave(value.trim() || null)}>Salvar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-zinc-600">
          Aparece no cartão da categoria quando o cardápio está no formato <strong>Categorias em grade</strong> (Identidade visual → Aparência do cardápio).
        </p>
        <ImageField value={value} onChange={setValue} />
        {!value && (
          <p className="text-xs text-zinc-500">
            {fallback ? 'Sem foto própria: a grade usa a foto do primeiro produto da categoria.' : 'Sem foto: a grade mostra o nome da categoria na cor da marca.'}
          </p>
        )}
      </div>
    </Modal>
  );
}
