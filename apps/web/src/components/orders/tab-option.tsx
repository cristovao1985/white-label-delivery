'use client';

import { UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Field, Input } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import { KIND_LABEL, type CustomerMatch } from '@/lib/customers';
import { formatPhone } from '@/lib/orders';
import { useCan } from '@/lib/permissions';

/** Loja com o fiado desligado: explica e deixa o gerente ligar ali mesmo. */
export function TabOff({ storeId, onTurnedOn }: { storeId: string; onTurnedOn: () => void }) {
  const can = useCan();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function turnOn() {
    setBusy(true);
    setError('');
    try {
      await api(`/stores/${storeId}`, { method: 'PATCH', json: { acceptsTab: true }, notify: 'Fiado habilitado nesta loja' });
      onTurnedOn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex w-full flex-col items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <p className="font-semibold">Esta loja não habilitou o fiado.</p>
      <p>
        Para habilitar: menu <strong>Lojas</strong> → escolha a loja → <strong>Dados</strong> → marque <strong>Vender fiado (pagar depois)</strong> e salve.
        {can('stores') ? ' Ou habilite agora mesmo:' : ' Só o dono ou o gerente pode habilitar.'}
      </p>
      {can('stores') && (
        <Button type="button" variant="ghost" disabled={busy} onClick={turnOn}>
          {busy ? 'Habilitando…' : 'Habilitar o fiado'}
        </Button>
      )}
      {error && <p className="text-red-700">{error}</p>}
    </div>
  );
}

export interface TabOwner {
  name: string;
  customerId?: string;
  courierId?: string;
  /** já se sabe de quem é a conta: pelo telefone do pedido ou cadastro novo confirmado */
  confirmed?: boolean;
}
export const hasOwner = (o: TabOwner) => !!o.name.trim() && !!(o.customerId || o.courierId || o.confirmed);

/** Última linha da lista: a pessoa ainda não tem cadastro. */
export function NewPersonRow({ name, onPick }: { name: string; onPick: () => void }) {
  return (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onPick} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-50">
      <UserPlus aria-hidden className="h-4 w-4 shrink-0 text-zinc-500" />
      <span>
        Cadastrar <strong>{name}</strong>
      </span>
    </button>
  );
}

/** Quem vai pagar depois: escolhe na lista (cliente, funcionário, entregador) ou digita um nome novo. */
export function TabOwnerField({ storeId, value, onChange }: { storeId: string; value: TabOwner; onChange: (o: TabOwner) => void }) {
  const [list, setList] = useState<CustomerMatch[]>([]);
  const picked = hasOwner(value);
  const term = picked ? '' : value.name.trim();
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      if (term.length < 2) return setList([]);
      api<CustomerMatch[]>(`/stores/${storeId}/customers/search?name=${encodeURIComponent(term)}`)
        .then((r) => alive && setList(r))
        .catch(() => alive && setList([]));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [term, storeId]);
  return (
    <div className="flex flex-col gap-2">
      <Field label="Quem vai pagar?" hint={picked ? `✓ Vai para a conta de ${value.name.trim()}.` : 'Digite o nome e escolha a pessoa na lista.'}>
        <Input value={value.name} onChange={(e) => onChange({ name: e.target.value })} maxLength={80} autoComplete="off" placeholder="Nome" />
      </Field>
      {!picked && term.length >= 2 && (
        <ul className="max-h-56 divide-y divide-zinc-100 overflow-y-auto rounded-xl ring-1 ring-zinc-200">
          {list.map((c) => (
            <li key={c.id ?? c.courierId}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-zinc-50"
                onClick={() => onChange({ name: c.name, ...(c.id ? { customerId: c.id } : c.courierId ? { courierId: c.courierId } : {}) })}
              >
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{c.name}</span> {c.kind !== 'customer' && <Badge>{KIND_LABEL[c.kind]}</Badge>}
                  {c.phone && <span className="block text-xs text-zinc-500">{formatPhone(c.phone)}</span>}
                </span>
                {c.openCents > 0 && <span className="text-xs text-amber-800">deve {formatBRL(c.openCents)}</span>}
              </button>
            </li>
          ))}
          <li>
            <NewPersonRow name={term} onPick={() => onChange({ name: term, confirmed: true })} />
          </li>
        </ul>
      )}
    </div>
  );
}
