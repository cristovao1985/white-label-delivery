'use client';

import { useState } from 'react';
import { Alert, Button, Field, Modal, Select } from '@/components/ui';
import { api, type Category } from '@/lib/api';
import { sizedLabels } from '@/lib/sized';

/** O que acontece com o preço ao mover entre tipos de categoria. */
export function moveHint(from: Category | undefined, to: Category | undefined) {
  if (!from || !to || from.id === to.id) return '';
  if (to.kind === 'pizza' && !(to.sizes?.length)) return `"${to.name}" ainda não tem tamanhos. Cadastre os tamanhos dela antes de mover.`;
  if (from.kind === 'standard' && to.kind === 'pizza') {
    return `Vira ${sizedLabels(to).one.toLowerCase()} em "${to.name}" com o preço atual em todos os tamanhos (ajuste depois na tabela). Os complementos do produto saem: passam a valer os da categoria.`;
  }
  if (from.kind === 'pizza' && to.kind === 'pizza') {
    return 'Os preços passam para os tamanhos de mesmo nome. Se nenhum tamanho tiver o mesmo nome, o menor preço vale para todos.';
  }
  if (from.kind === 'pizza' && to.kind === 'standard') return 'Vira um produto comum com o menor preço atual. Os preços por tamanho são apagados.';
  return '';
}

/** Mover um produto (ou sabor) para outra categoria da mesma loja. */
export function MoveModal({
  productId,
  productName,
  currentCategoryId,
  categories,
  onClose,
  onMoved,
}: {
  productId: string;
  productName: string;
  currentCategoryId: string;
  categories: Category[];
  onClose: () => void;
  onMoved: () => void;
}) {
  const from = categories.find((c) => c.id === currentCategoryId);
  // categorias do mesmo tipo primeiro: mover um refrigerante não deve sugerir a categoria de pizza
  const others = categories
    .filter((c) => c.id !== currentCategoryId)
    .sort((a, b) => Number(a.kind !== from?.kind) - Number(b.kind !== from?.kind));
  const [target, setTarget] = useState(others[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const to = categories.find((c) => c.id === target);
  const blocked = to?.kind === 'pizza' && !(to.sizes?.length);

  async function move() {
    setSaving(true);
    setError('');
    try {
      await api(`/products/${productId}`, { method: 'PATCH', json: { categoryId: target } });
      onMoved();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Mover "${productName}"`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={move} disabled={!target || saving || blocked}>
            {saving ? 'Movendo…' : 'Mover'}
          </Button>
        </>
      }
    >
      {others.length === 0 ? (
        <p className="text-sm text-zinc-600">Não há outra categoria nesta loja. Crie uma categoria primeiro.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-zinc-600">
            Hoje em <strong>{from?.name}</strong>. Pedidos antigos não mudam.
          </p>
          <Field label="Mover para">
            <Select value={target} onChange={(e) => setTarget(e.target.value)} autoFocus>
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.kind === 'pizza' ? ` (${sizedLabels(c).item} · tamanhos)` : ''}
                </option>
              ))}
            </Select>
          </Field>
          {moveHint(from, to) && <p className={`text-xs ${blocked ? 'text-red-600' : 'text-amber-800'}`}>{moveHint(from, to)}</p>}
          {error && <Alert>{error}</Alert>}
        </div>
      )}
    </Modal>
  );
}
