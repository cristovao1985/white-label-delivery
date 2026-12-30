'use client';

import { useState } from 'react';
import { Alert, Button, Field, Input, Modal, Select } from '@/components/ui';
import { parseMoney } from '@/lib/menu-sheet';
import type { PlatformTenant } from '@/lib/platform';
import { brl, percent, platformPart, termsOf, toInput, useClients, type Terms } from '@/lib/reseller';

/** Mostra na hora quanto fica para cada lado, por loja. */
export function SplitPreview({ priceCents, terms, mine }: { priceCents: number; terms: Terms; mine: 'platform' | 'reseller' }) {
  if (priceCents < terms.minPriceCents) return <p className="text-sm text-red-600">O mínimo é {brl(terms.minPriceCents)} por loja.</p>;
  const platform = platformPart(priceCents, terms);
  const parts = [
    { label: mine === 'reseller' ? 'Você fica com' : 'O revendedor fica com', value: priceCents - platform },
    { label: mine === 'platform' ? 'Você fica com' : 'Parte da plataforma', value: platform },
  ];
  return (
    <div className="rounded-lg bg-zinc-50 p-3 text-sm ring-1 ring-zinc-200">
      <dl className="grid grid-cols-2 gap-3">
        {(mine === 'platform' ? [...parts].reverse() : parts).map((p) => (
          <div key={p.label}>
            <dt className="text-xs text-zinc-500">{p.label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{brl(p.value)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-zinc-500">
        Por loja, por mês. A parte da plataforma é o mínimo ({brl(terms.minPriceCents)}) mais {percent(terms.commissionBps)} do que passar dele.
      </p>
    </div>
  );
}

/** Mensalidade por loja (e, para a plataforma, de qual revenda o cliente é). Usado no cadastro e na lista. */
export function BillingFields({ price, resellerId, onPrice, onReseller }: { price: string; resellerId: string; onPrice: (v: string) => void; onReseller: (v: string) => void }) {
  const scope = useClients();
  const reseller = scope.kind === 'platform' ? scope.resellers.find((r) => r.id === resellerId) : undefined;
  const terms = scope.kind === 'reseller' ? scope.terms : reseller && scope.settings ? termsOf(reseller, scope.settings) : null;
  const standard = terms ? terms.minPriceCents : scope.kind === 'platform' ? (scope.settings?.directPriceCents ?? 0) : 0;
  const cents = parseMoney(price);
  return (
    <div className="flex flex-col gap-4">
      {scope.kind === 'platform' && scope.resellers.length > 0 && (
        <Field label="De quem é o cliente">
          <Select value={resellerId} onChange={(e) => onReseller(e.target.value)}>
            <option value="">Meu cliente (direto)</option>
            {scope.resellers
              .filter((r) => r.isActive || r.id === resellerId)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  Revenda: {r.name}
                </option>
              ))}
          </Select>
        </Field>
      )}
      <Field label="Mensalidade por loja (R$)" hint={`Vazio: ${brl(standard)}${terms ? ', o mínimo da revenda' : ', o valor padrão'}.${terms ? ' É só o registro: cliente de revenda ainda não é cobrado pelo sistema.' : ' Para cobrar pelo sistema, ligue o cliente em Cobranças.'}`}>
        <Input value={price} onChange={(e) => onPrice(e.target.value)} inputMode="decimal" placeholder={toInput(standard) || '0'} />
      </Field>
      {cents === null ? <p className="text-sm text-red-600">Valor inválido. Exemplo: 149,90</p> : terms && <SplitPreview priceCents={cents ?? standard} terms={terms} mine={scope.kind} />}
    </div>
  );
}

export function BillingModal({ tenant, onClose, onSaved }: { tenant: PlatformTenant; onClose: () => void; onSaved: () => void }) {
  const { api, base, kind } = useClients();
  const [price, setPrice] = useState(toInput(tenant.monthlyPriceCents));
  const [resellerId, setResellerId] = useState(tenant.resellerId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    const cents = parseMoney(price);
    if (cents === null) return setError('Valor inválido. Exemplo: 149,90');
    setBusy(true);
    setError('');
    try {
      await api(`${base}/tenants/${tenant.id}/billing`, { method: 'PUT', json: { monthlyPriceCents: cents ?? null, ...(kind === 'platform' ? { resellerId: resellerId || null } : {}) } });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Mensalidade · ${tenant.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <BillingFields price={price} resellerId={resellerId} onPrice={setPrice} onReseller={setResellerId} />
        {tenant.stores > 1 && <p className="text-sm text-zinc-600">Este cliente tem {tenant.stores} lojas ativas: o total do mês é o valor vezes {tenant.stores}.</p>}
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  );
}
