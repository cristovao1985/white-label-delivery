"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Alert, Badge, Button, Card, Input, Switch } from "@/components/ui";
import {
  api,
  describeGroupRule,
  formatBRL,
  type Category,
  type Menu,
  type OptionGroup,
  type Product,
} from "@/lib/api";
import { OptionGroupModal } from "./option-group-modal";
import { PizzaEditor } from "./pizza-editor";
import { ProductModal } from "./product-modal";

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
  const [view, setView] = useState<"produtos" | "complementos">("produtos");
  const [error, setError] = useState("");
  const [productModal, setProductModal] = useState<ProductModalState>(null);
  const [groupModal, setGroupModal] = useState<GroupModalState>(null);
  const [newCategory, setNewCategory] = useState("");
  const [newCategoryKind, setNewCategoryKind] = useState<"standard" | "pizza">(
    "standard",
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
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
      reload();
    }
  };

  if (!menu)
    return error ? (
      <Alert>{error}</Alert>
    ) : (
      <p className="text-zinc-500">Carregando cardápio…</p>
    );

  // ------------------------------------------------------------- categorias

  const addCategory = (e: FormEvent) => {
    e.preventDefault();
    if (!newCategory.trim()) return;
    run(async () => {
      await api(`/stores/${storeId}/categories`, {
        method: "POST",
        json: { name: newCategory.trim(), kind: newCategoryKind },
      });
      setNewCategory("");
      await reload();
    });
  };

  const moveCategory = (i: number, d: -1 | 1) => {
    const list = swap(menu.categories, i, i + d);
    if (!list) return;
    setMenu({ ...menu, categories: list });
    run(() =>
      api(`/stores/${storeId}/categories/order`, {
        method: "PUT",
        json: { ids: list.map((c) => c.id) },
      }),
    );
  };

  const patchCategory = (
    c: Category,
    patch: Partial<Pick<Category, "name" | "isActive">>,
  ) => {
    setMenu({
      ...menu,
      categories: menu.categories.map((x) =>
        x.id === c.id ? { ...x, ...patch } : x,
      ),
    });
    run(() => api(`/categories/${c.id}`, { method: "PATCH", json: patch }));
  };

  const renameCategory = (c: Category) => {
    const name = prompt("Nome da categoria", c.name)?.trim();
    if (name && name !== c.name) patchCategory(c, { name });
  };

  const deleteCategory = (c: Category) => {
    if (!confirm(`Excluir a categoria "${c.name}"?`)) return;
    run(async () => {
      await api(`/categories/${c.id}`, { method: "DELETE" });
      await reload();
    });
  };

  // --------------------------------------------------------------- produtos

  const moveProduct = (c: Category, i: number, d: -1 | 1) => {
    const list = swap(c.products, i, i + d);
    if (!list) return;
    setMenu({
      ...menu,
      categories: menu.categories.map((x) =>
        x.id === c.id ? { ...x, products: list } : x,
      ),
    });
    run(() =>
      api(`/categories/${c.id}/products/order`, {
        method: "PUT",
        json: { ids: list.map((p) => p.id) },
      }),
    );
  };

  const setAvailable = (p: Product, isAvailable: boolean) => {
    setMenu({
      ...menu,
      categories: menu.categories.map((c) => ({
        ...c,
        products: c.products.map((x) =>
          x.id === p.id ? { ...x, isAvailable } : x,
        ),
      })),
    });
    run(() =>
      api(`/products/${p.id}/available`, {
        method: "PUT",
        json: { isAvailable },
      }),
    );
  };

  // ------------------------------------------------------------------ grupos

  const deleteGroup = (g: OptionGroup) => {
    const usage = g.productCount
      ? ` Ele será removido de ${g.productCount} produto(s).`
      : "";
    if (!confirm(`Excluir o grupo "${g.name}"?${usage}`)) return;
    run(async () => {
      await api(`/option-groups/${g.id}`, { method: "DELETE" });
      await reload();
    });
  };

  const totalProducts = menu.categories.reduce(
    (n, c) => n + c.products.length,
    0,
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-2">
        {(
          [
            ["produtos", `Produtos (${totalProducts})`],
            ["complementos", `Complementos (${menu.optionGroups.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setView(id)}
            className={`rounded-full px-4 py-1.5 text-sm ${view === id ? "bg-zinc-900 text-white" : "bg-white text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-50"}`}
          >
            {label}
          </button>
        ))}
        {view === "complementos" && (
          <Button className="ml-auto" onClick={() => setGroupModal({})}>
            Novo grupo
          </Button>
        )}
      </div>

      <Alert>{error}</Alert>

      {view === "produtos" && (
        <>
          {/* nova categoria: no topo, antes dos produtos */}
          <form
            onSubmit={addCategory}
            className="flex gap-2 rounded-xl bg-white p-3 shadow-sm ring-1 ring-zinc-200"
          >
            <Input
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder={
                menu.categories.length
                  ? "Nova categoria, ex.: Sobremesas"
                  : "Primeira categoria, ex.: Pizzas"
              }
              className="flex-1"
              aria-label="Nome da nova categoria"
            />
            <select
              value={newCategoryKind}
              onChange={(e) =>
                setNewCategoryKind(e.target.value as "standard" | "pizza")
              }
              aria-label="Tipo da categoria"
              className="rounded-lg border border-zinc-300 bg-white px-2 text-sm"
            >
              <option value="standard">Produtos comuns</option>
              <option value="pizza">Pizza (tamanhos e meio a meio)</option>
            </select>
            <Button disabled={!newCategory.trim()}>+ Categoria</Button>
          </form>

          {menu.categories.map((c, ci) => (
            <Card key={c.id}>
              <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3
                  className={`text-base font-semibold ${c.isActive ? "" : "text-zinc-400"}`}
                >
                  {c.name}
                </h3>
                {c.kind === "pizza" && <Badge tone="brand">Pizza</Badge>}
                {!c.isActive && <Badge>Oculta no catálogo</Badge>}
                {c.kind !== "pizza" && (
                  <Button
                    className="py-1 text-xs"
                    onClick={() => setProductModal({ categoryId: c.id })}
                  >
                    + Produto
                  </Button>
                )}
                <span className="ml-auto flex items-center gap-1 text-sm text-zinc-400">
                  <Switch
                    label={
                      c.isActive ? "Ocultar categoria" : "Mostrar categoria"
                    }
                    checked={c.isActive}
                    onChange={(v) => patchCategory(c, { isActive: v })}
                  />
                  <button
                    aria-label="Subir categoria"
                    onClick={() => moveCategory(ci, -1)}
                    className="px-1.5 hover:text-zinc-800"
                  >
                    ↑
                  </button>
                  <button
                    aria-label="Descer categoria"
                    onClick={() => moveCategory(ci, 1)}
                    className="px-1.5 hover:text-zinc-800"
                  >
                    ↓
                  </button>
                  <button
                    onClick={() => renameCategory(c)}
                    className="px-1.5 hover:text-zinc-800"
                  >
                    Renomear
                  </button>
                  <button
                    onClick={() => deleteCategory(c)}
                    className="px-1.5 hover:text-red-600"
                  >
                    Excluir
                  </button>
                </span>
              </header>

              {c.kind === "pizza" ? (
                <PizzaEditor
                  category={c}
                  optionGroups={menu.optionGroups}
                  onChanged={reload}
                />
              ) : (
                <>
                  <ul className="divide-y divide-zinc-100">
                    {c.products.map((p, pi) => (
                      <li key={p.id} className="flex items-center gap-3 py-3">
                        <div className="hidden h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-100 sm:block">
                          {p.imageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={p.imageUrl}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <button
                          onClick={() =>
                            setProductModal({ product: p, categoryId: c.id })
                          }
                          className="min-w-0 flex-1 text-left"
                        >
                          <span
                            className={`flex flex-wrap items-center gap-2 font-medium ${p.isAvailable ? "" : "text-zinc-400"}`}
                          >
                            {p.name}
                            {!p.isAvailable && (
                              <Badge tone="red">Esgotado</Badge>
                            )}
                            {!p.showInCatalog && (
                              <Badge>Fora do catálogo</Badge>
                            )}
                            {p.optionGroupIds.length > 0 && (
                              <Badge tone="brand">
                                {p.optionGroupIds.length} complemento(s)
                              </Badge>
                            )}
                          </span>
                          {p.description && (
                            <span className="block truncate text-sm text-zinc-500">
                              {p.description}
                            </span>
                          )}
                        </button>
                        <span className="w-20 shrink-0 text-right text-sm sm:w-24">
                          {p.promoPriceCents != null ? (
                            <>
                              <span className="block text-xs text-zinc-400 line-through">
                                {formatBRL(p.priceCents)}
                              </span>
                              <span className="font-medium text-emerald-700">
                                {formatBRL(p.promoPriceCents)}
                              </span>
                            </>
                          ) : (
                            <span className="font-medium">
                              {formatBRL(p.priceCents)}
                            </span>
                          )}
                        </span>
                        <Switch
                          label={
                            p.isAvailable
                              ? "Marcar como esgotado"
                              : "Marcar como disponível"
                          }
                          checked={p.isAvailable}
                          onChange={(v) => setAvailable(p, v)}
                        />
                        <span className="flex shrink-0 flex-col text-xs leading-none text-zinc-400">
                          <button
                            aria-label="Subir produto"
                            onClick={() => moveProduct(c, pi, -1)}
                            className="px-1 py-0.5 hover:text-zinc-800"
                          >
                            ▲
                          </button>
                          <button
                            aria-label="Descer produto"
                            onClick={() => moveProduct(c, pi, 1)}
                            className="px-1 py-0.5 hover:text-zinc-800"
                          >
                            ▼
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {c.products.length === 0 && (
                    <button
                      onClick={() => setProductModal({ categoryId: c.id })}
                      className="w-full rounded-lg border border-dashed border-zinc-300 py-4 text-sm text-zinc-500 hover:border-brand hover:text-zinc-800"
                    >
                      Nenhum produto nesta categoria. Clique para adicionar o
                      primeiro.
                    </button>
                  )}
                </>
              )}
            </Card>
          ))}
        </>
      )}

      {view === "complementos" && (
        <div className="grid gap-3 lg:grid-cols-2">
          {menu.optionGroups.map((g) => (
            <Card key={g.id}>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{g.name}</h3>
                  <Badge tone={g.minSelect > 0 ? "amber" : "zinc"}>
                    {describeGroupRule(g)}
                  </Badge>
                </div>
                <ul className="text-sm text-zinc-600">
                  {g.options.map((o) => (
                    <li
                      key={o.id}
                      className={`flex justify-between ${o.isAvailable ? "" : "text-zinc-400 line-through"}`}
                    >
                      <span>
                        {o.name}
                        {o.maxQuantity > 1 && (
                          <span className="text-zinc-400">
                            {" "}
                            (até {o.maxQuantity}x)
                          </span>
                        )}
                      </span>
                      <span>
                        {o.priceCents
                          ? `+ ${formatBRL(o.priceCents)}`
                          : "grátis"}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-xs text-zinc-400">
                    {g.productCount
                      ? `Usado em ${g.productCount} produto(s)`
                      : "Ainda não usado em produtos"}
                  </span>
                  <Button
                    variant="ghost"
                    className="ml-auto py-1"
                    onClick={() => setGroupModal({ group: g })}
                  >
                    Editar
                  </Button>
                  <Button
                    variant="danger"
                    className="py-1"
                    onClick={() => deleteGroup(g)}
                  >
                    Excluir
                  </Button>
                </div>
              </div>
            </Card>
          ))}
          {menu.optionGroups.length === 0 && (
            <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500 lg:col-span-2">
              Grupos de complementos são as escolhas do produto: tamanho,
              sabores, adicionais, ponto da carne.
              <br />
              Crie um grupo e depois vincule aos produtos.
            </div>
          )}
        </div>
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
