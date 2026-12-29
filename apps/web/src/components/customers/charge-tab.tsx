'use client';

import { useEffect, useState } from 'react';
import { localToday } from '@/components/date-range';
import { Alert, Badge, Button, Field, Input, Modal } from '@/components/ui';
import { api, formatBRL, parseBRL } from '@/lib/api';
import { notify } from '@/lib/notify';
import type { CurrentCash } from '@/lib/cash';
import { KIND_LABEL, type CustomerList, type CustomerRow } from '@/lib/customers';
import { formatPhone } from '@/lib/orders';

type Person = Pick<CustomerRow, 'id' | 'name' | 'tabLimitCents' | 'openCents'>;

/** Soma na conta sem pedido: dívida do caderno, cobrança avulsa ou vale. Sem pessoa, começa pela busca. */
export function ChargeTabModal({ storeId, person: given, onClose, onDone }: { storeId: string; person?: Person; onClose: () => void; onDone: () => void }) {
  const [person, setPerson] = useState<Person | null>(given ?? null);
  const [kind, setKind] = useState<'debt' | 'advance'>('debt');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(localToday());
  const [paidWith, setPaidWith] = useState<'cash' | 'pix'>('cash');
  const [cashClosed, setCashClosed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<CurrentCash>(`/stores/${storeId}/cash/current`)
      .then((c) => setCashClosed(!c.register))
      .catch(() => {});
  }, [storeId]);

  const cents = amount.trim() ? parseBRL(amount) : 0;
  const after = person ? person.openCents + cents : 0;

  async function save() {
    if (!person) return setError('Escolha a pessoa');
    if (!(cents > 0)) return setError('Informe o valor');
    setBusy(true);
    setError('');
    try {
      const r = await api<{ openCents: number }>(`/stores/${storeId}/tabs/charges`, {
        method: 'POST',
        notify: false,
        json: {
          customerId: person.id,
          kind,
          amountCents: cents,
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(kind === 'debt' ? { date } : { paidWith }),
        },
      });
      notify.success(`${formatBRL(cents)} ${kind === 'advance' ? 'de vale na conta' : 'na conta'} de ${person.name}`, `Agora deve ${formatBRL(r.openCents)}.`);
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={person ? `Lançar na conta de ${person.name}` : 'Lançar na conta'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          {person && (
            <Button onClick={save} disabled={busy || !(cents > 0)}>
              {busy ? 'Lançando…' : `Lançar ${formatBRL(cents > 0 ? cents : 0)}`}
            </Button>
          )}
        </>
      }
    >
      {!person ? (
        <PersonSearch storeId={storeId} onPick={setPerson} />
      ) : (
        <div className="flex flex-col gap-4 text-sm">
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="sr-only">O que lançar</legend>
            <Choice name="tipo" checked={kind === 'debt'} onPick={() => setKind('debt')} title="Dívida ou cobrança" text="Dívida antiga do caderno, uniforme, algo quebrado. Não mexe no caixa." />
            <Choice name="tipo" checked={kind === 'advance'} onPick={() => setKind('advance')} title="Vale" text="A loja entrega dinheiro agora e a pessoa paga depois." />
          </fieldset>
          {kind === 'advance' && (
            <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <legend className="mb-2 font-medium">Como a loja entregou</legend>
              {(
                [
                  ['cash', 'Dinheiro da gaveta'],
                  ['pix', 'Pix'],
                ] as const
              ).map(([id, label]) => (
                <label key={id} className="flex items-center gap-2">
                  <input type="radio" name="como" className="h-4 w-4 accent-[var(--brand-primary)]" checked={paidWith === id} onChange={() => setPaidWith(id)} />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Valor (R$)" hint={cents > 0 ? `A conta vai a ${formatBRL(after)}.` : person.openCents ? `Já deve ${formatBRL(person.openCents)}.` : undefined}>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" autoFocus />
            </Field>
            {kind === 'debt' && (
              <Field label="De quando é">
                <Input type="date" value={date} max={localToday()} onChange={(e) => setDate(e.target.value || localToday())} />
              </Field>
            )}
          </div>
          <Field label="Motivo (opcional)">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} placeholder={kind === 'debt' ? 'ex.: caderno até novembro' : 'ex.: gasolina'} />
          </Field>
          {kind === 'advance' && (
            <p className="text-xs text-zinc-600">
              {paidWith === 'pix'
                ? 'O Pix saiu do banco: só entra na conta da pessoa, sem mexer no caixa.'
                : cashClosed
                  ? 'O caixa está fechado. Abra o caixa antes: o dinheiro sai da gaveta de hoje.'
                  : 'Sai da gaveta do caixa aberto agora, como sangria “Vale”.'}
            </p>
          )}
          {person.tabLimitCents != null && after > person.tabLimitCents && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">Passa do limite de fiado desta pessoa ({formatBRL(person.tabLimitCents)}). Dá para lançar assim mesmo.</p>
          )}
          <Alert>{error}</Alert>
        </div>
      )}
    </Modal>
  );
}

function Choice({ name, checked, onPick, title, text }: { name: string; checked: boolean; onPick: () => void; title: string; text: string }) {
  return (
    <label className={`flex cursor-pointer gap-2 rounded-xl p-3 ring-1 ${checked ? 'bg-zinc-50 ring-2 ring-zinc-900' : 'ring-zinc-200 hover:bg-zinc-50'}`}>
      <input type="radio" name={name} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand-primary)]" checked={checked} onChange={onPick} />
      <span>
        <span className="block font-medium">{title}</span>
        <span className="block text-xs text-zinc-600">{text}</span>
      </span>
    </label>
  );
}

function PersonSearch({ storeId, onPick }: { storeId: string; onPick: (p: Person) => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<CustomerRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    const t = setTimeout(
      () =>
        api<CustomerList>(`/stores/${storeId}/customers?sort=name&q=${encodeURIComponent(q.trim())}`)
          .then((r) => alive && setList(r.customers))
          .catch((e) => alive && setError(e.message)),
      q ? 250 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [storeId, q]);
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Field label="De quem é a conta?">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou telefone" autoFocus maxLength={60} />
      </Field>
      <Alert>{error}</Alert>
      {list?.length === 0 && <p className="text-zinc-600">Ninguém com esse nome. Feche e use “Novo cadastro”.</p>}
      <ul className="max-h-72 divide-y divide-zinc-100 overflow-y-auto">
        {list?.map((c) => (
          <li key={c.id}>
            <button className="flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left hover:bg-zinc-50" onClick={() => onPick(c)}>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{c.name}</span> {c.kind !== 'customer' && <Badge>{KIND_LABEL[c.kind]}</Badge>}
                {c.phone && <span className="block text-xs text-zinc-500">{formatPhone(c.phone)}</span>}
              </span>
              {c.openCents > 0 && <span className="text-xs text-amber-800">deve {formatBRL(c.openCents)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
