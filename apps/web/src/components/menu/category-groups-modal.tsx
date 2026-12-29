'use client';

import { useState } from 'react';
import { Alert, Button, Modal } from '@/components/ui';
import { api, describeGroupRule, type Category, type OptionGroup } from '@/lib/api';

/** Liga (ou tira) um grupo de complementos de todos os produtos de uma categoria sem tamanhos. */
export function CategoryGroupsModal({
  category,
  optionGroups,
  onClose,
  onChanged,
}: {
  category: Category;
  optionGroups: OptionGroup[];
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const [first, setFirst] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const total = category.products.length;

  async function link(g: OptionGroup, linked: boolean, count: number) {
    if (!linked && !confirm(`Tirar "${g.name}" de ${count === 1 ? '1 produto' : `${count} produtos`} de "${category.name}"? O grupo continua na aba Complementos.`)) return;
    setSaving(g.id);
    setError('');
    try {
      await api(`/categories/${category.id}/products/option-group`, {
        method: 'PUT',
        json: { groupId: g.id, linked, first },
        notify: linked ? `"${g.name}" ligado em todos os produtos` : `"${g.name}" tirado dos produtos`,
      });
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
    setSaving('');
  }

  return (
    <Modal title={`Complementos · ${category.name}`} onClose={onClose} footer={<Button onClick={onClose}>Fechar</Button>}>
      <div className="flex flex-col gap-3 text-sm">
        {total === 0 ? (
          <p className="text-zinc-600">Esta categoria ainda não tem produtos.</p>
        ) : optionGroups.length === 0 ? (
          <p className="text-zinc-600">Nenhum grupo cadastrado ainda. Crie um na aba Complementos e volte aqui.</p>
        ) : (
          <>
            <p className="text-zinc-600">
              Ligue um grupo em todos os produtos desta categoria de uma vez. Para mudar só um produto, abra o produto. Produto novo não recebe o grupo sozinho.
            </p>
            <label className="flex items-center gap-2 text-zinc-800">
              <input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} className="h-4 w-4" />
              Ao ligar, mostrar antes dos outros complementos
            </label>
            <ul className="flex flex-col gap-2">
              {optionGroups.map((g) => {
                const count = category.products.filter((p) => p.optionGroupIds.includes(g.id)).length;
                return (
                  <li key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-zinc-50 px-3 py-2">
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="font-medium text-zinc-900">{g.name}</p>
                      <p className="text-xs text-zinc-600">{describeGroupRule(g)}</p>
                      <p className={`text-xs ${count === total ? 'font-medium text-emerald-800' : 'text-zinc-600'}`}>
                        {count === 0 ? 'Em nenhum produto' : count === total ? 'Em todos os produtos' : `Em ${count} de ${total} produtos`}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {count > 0 && (
                        <Button variant="ghost" className="px-2.5 py-1.5 text-xs" disabled={!!saving} onClick={() => link(g, false, count)}>
                          Tirar
                        </Button>
                      )}
                      {count < total && (
                        <Button className="px-2.5 py-1.5 text-xs" disabled={!!saving} onClick={() => link(g, true, count)}>
                          {saving === g.id ? 'Salvando…' : 'Ligar em todos'}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  );
}
