'use client';

import { useState } from 'react';
import { Alert, Button, Field, Input, Modal, Select, Switch } from '@/components/ui';
import { api, centsToInput, describeGroupRule, parseBRL, type OptionGroup } from '@/lib/api';

type Rule = 'required-one' | 'optional' | 'custom';

interface OptionRow {
  key: string;
  id?: string;
  name: string;
  price: string;
  maxQuantity: number;
  isAvailable: boolean;
}

let keySeq = 0;
const newRow = (): OptionRow => ({ key: `n${keySeq++}`, name: '', price: '', maxQuantity: 1, isAvailable: true });

function initialRule(g?: OptionGroup): Rule {
  if (!g) return 'required-one';
  if (g.minSelect === 1 && g.maxSelect === 1) return 'required-one';
  if (g.minSelect === 0) return 'optional';
  return 'custom';
}

export function OptionGroupModal({
  storeId,
  group,
  onClose,
  onSaved,
}: {
  storeId: string;
  group?: OptionGroup;
  onClose: () => void;
  onSaved: (g: OptionGroup) => void;
}) {
  const [name, setName] = useState(group?.name ?? '');
  const [rule, setRule] = useState<Rule>(initialRule(group));
  const [min, setMin] = useState(group?.minSelect ?? 1);
  const [max, setMax] = useState(group?.maxSelect ?? 1);
  const [rows, setRows] = useState<OptionRow[]>(
    group?.options.map((o) => ({
      key: o.id,
      id: o.id,
      name: o.name,
      price: o.priceCents ? centsToInput(o.priceCents) : '',
      maxQuantity: o.maxQuantity,
      isAvailable: o.isAvailable,
    })) ?? [newRow(), newRow()],
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const minSelect = rule === 'required-one' ? 1 : rule === 'optional' ? 0 : min;
  const maxSelect = rule === 'required-one' ? 1 : max;

  const update = (key: string, patch: Partial<OptionRow>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const move = (i: number, d: -1 | 1) =>
    setRows((r) => {
      const j = i + d;
      if (j < 0 || j >= r.length) return r;
      const copy = [...r];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });

  async function save() {
    setError('');
    const options = rows
      .filter((r) => r.name.trim())
      .map((r) => ({
        ...(r.id ? { id: r.id } : {}),
        name: r.name.trim(),
        priceCents: parseBRL(r.price),
        maxQuantity: r.maxQuantity,
        isAvailable: r.isAvailable,
      }));
    setSaving(true);
    try {
      const body = { name: name.trim(), minSelect, maxSelect, options };
      const saved = group
        ? await api<OptionGroup>(`/option-groups/${group.id}`, { method: 'PUT', json: body })
        : await api<OptionGroup>(`/stores/${storeId}/option-groups`, { method: 'POST', json: body });
      onSaved(saved);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={group ? 'Editar grupo de complementos' : 'Novo grupo de complementos'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving || !name.trim()}>
            {saving ? 'Salvando…' : 'Salvar grupo'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome do grupo" hint='Aparece para o cliente, ex.: "Escolha o tamanho"'>
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Regra de escolha">
            <Select value={rule} onChange={(e) => setRule(e.target.value as Rule)}>
              <option value="required-one">Obrigatório: escolher exatamente 1</option>
              <option value="optional">Opcional: o cliente escolhe se quiser</option>
              <option value="custom">Personalizado (mínimo e máximo)</option>
            </Select>
          </Field>
          {rule !== 'required-one' && (
            <div className="grid grid-cols-2 gap-4 sm:col-span-2">
              {rule === 'custom' && (
                <Field label="Mínimo de escolhas">
                  <Input type="number" min={0} value={min} onChange={(e) => setMin(Number(e.target.value))} />
                </Field>
              )}
              <Field label="Máximo de escolhas">
                <Input type="number" min={1} value={max} onChange={(e) => setMax(Number(e.target.value))} />
              </Field>
            </div>
          )}
          <p className="text-sm text-zinc-500 sm:col-span-2">
            O cliente verá: <strong className="text-zinc-800">{describeGroupRule({ minSelect, maxSelect })}</strong>
          </p>
        </div>

        <div>
          <div className="mb-2 grid grid-cols-[1fr_96px_72px_36px_56px] gap-2 px-1 text-xs font-medium text-zinc-500">
            <span>Opção</span>
            <span>Preço (R$)</span>
            <span title="Quantas vezes o cliente pode escolher esta opção">Qtd. máx.</span>
            <span title="Disponível">Disp.</span>
            <span />
          </div>
          <ul className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <li key={r.key} className="grid grid-cols-[1fr_96px_72px_36px_56px] items-center gap-2">
                <Input placeholder="ex.: Bacon" value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} />
                <Input inputMode="decimal" placeholder="0,00" value={r.price} onChange={(e) => update(r.key, { price: e.target.value })} />
                <Input
                  type="number"
                  min={1}
                  value={r.maxQuantity}
                  onChange={(e) => update(r.key, { maxQuantity: Math.max(1, Number(e.target.value)) })}
                />
                <Switch label="Disponível" checked={r.isAvailable} onChange={(v) => update(r.key, { isAvailable: v })} />
                <span className="flex text-zinc-400">
                  <button type="button" aria-label="Subir" onClick={() => move(i, -1)} className="px-1 hover:text-zinc-800">
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="Remover opção"
                    onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}
                    className="px-1 hover:text-red-600"
                  >
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setRows((r) => [...r, newRow()])} className="mt-3 text-sm font-medium text-brand hover:underline">
            + Adicionar opção
          </button>
        </div>
        {group && group.productCount > 1 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Este grupo é usado em {group.productCount} produtos. As alterações valem para todos eles.
          </p>
        )}
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}
