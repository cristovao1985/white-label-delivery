'use client';

import { useState } from 'react';
import { Alert, Button, Checkbox, Field, Input, Modal, Select } from '@/components/ui';
import { api, centsToInput, parseBRL, type StoreSummary } from '@/lib/api';
import { FULL_FEE, PAY_LABEL, VEHICLE_LABEL, ruleOf, type Courier, type PayRule, type Vehicle } from '@/lib/deliveries';
import { formatPhone } from '@/lib/orders';
import { useStoreScope } from '@/lib/permissions';

export function CourierModal({
  courier,
  prefill,
  stores,
  onClose,
  onSaved,
}: {
  courier?: Courier;
  /** novo cadastro já preenchido (ex.: entregador que pediu acesso pelo app) */
  prefill?: { name: string; phone: string; vehicle?: Vehicle; vehiclePlate?: string | null };
  stores: StoreSummary[];
  onClose: () => void;
  onSaved: () => void;
}) {
  // cuida só de algumas lojas: o entregador atende só elas
  const restricted = !!useStoreScope();
  const [form, setForm] = useState({
    name: courier?.name ?? prefill?.name ?? '',
    phone: formatPhone(courier?.phone ?? prefill?.phone ?? ''),
    document: courier?.document ?? '',
    vehicle: courier?.vehicle ?? prefill?.vehicle ?? ('motorcycle' as Vehicle),
    vehiclePlate: courier?.vehiclePlate ?? prefill?.vehiclePlate ?? '',
    // padrão para novos entregadores: fica com a taxa de entrega (costume da região)
    payRule: courier ? ruleOf(courier.payType, courier.payValue) : ('full_fee' as PayRule),
    // percentual é guardado ×100 (8000 = 80%); valores em dinheiro, em centavos
    payValue: courier
      ? courier.payType === 'percent_of_fee'
        ? String(courier.payValue / 100)
        : centsToInput(courier.payValue)
      : '',
    isActive: courier?.isActive ?? true,
    allStores: !restricted && (!courier || courier.storeIds.length === 0),
    storeIds: courier?.storeIds ?? (restricted ? stores.map((s) => s.id) : []),
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    setError('');
    const payType = form.payRule === 'full_fee' ? 'percent_of_fee' : form.payRule;
    const payValue =
      form.payRule === 'full_fee'
        ? FULL_FEE
        : form.payRule === 'percent_of_fee'
          ? Math.round(Number(form.payValue.replace(',', '.')) * 100) || 0
          : parseBRL(form.payValue);
    if (form.payRule === 'percent_of_fee' && payValue > FULL_FEE) return setError('O percentual não pode passar de 100%');
    if (form.payRule !== 'full_fee' && payValue <= 0) return setError('Informe o valor do pagamento');
    if (!form.allStores && !form.storeIds.length) return setError('Escolha pelo menos uma loja');
    const body = {
      name: form.name.trim(),
      phone: form.phone,
      document: form.document.trim() || null,
      vehicle: form.vehicle,
      vehiclePlate: form.vehiclePlate.trim().toUpperCase() || null,
      payType,
      payValue,
      isActive: form.isActive,
      storeIds: form.allStores ? [] : form.storeIds,
    };
    setSaving(true);
    try {
      if (courier) await api(`/couriers/${courier.id}`, { method: 'PATCH', json: body });
      else await api('/couriers', { method: 'POST', json: body });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={courier ? 'Editar entregador' : 'Novo entregador'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving || form.name.trim().length < 2}>
            {saving ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome">
            <Input autoFocus value={form.name} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label="Celular / WhatsApp">
            <Input type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="(11) 90000-0000" />
          </Field>
          <Field label="Veículo">
            <Select value={form.vehicle} onChange={(e) => set('vehicle', e.target.value as Vehicle)}>
              {(Object.keys(VEHICLE_LABEL) as Vehicle[]).map((v) => (
                <option key={v} value={v}>
                  {VEHICLE_LABEL[v]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Placa (opcional)">
            <Input value={form.vehiclePlate} onChange={(e) => set('vehiclePlate', e.target.value)} maxLength={10} />
          </Field>
          <Field label="CPF / CNPJ (opcional)">
            <Input value={form.document} onChange={(e) => set('document', e.target.value)} maxLength={20} />
          </Field>
        </div>

        <fieldset className="rounded-xl border border-zinc-200 p-4">
          <legend className="px-1 text-sm font-medium">Pagamento</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Forma">
              <Select value={form.payRule} onChange={(e) => set('payRule', e.target.value as PayRule)}>
                {(Object.keys(PAY_LABEL) as PayRule[]).map((p) => (
                  <option key={p} value={p}>
                    {PAY_LABEL[p]}
                  </option>
                ))}
              </Select>
            </Field>
            {form.payRule === 'full_fee' ? (
              <p className="self-end pb-2 text-xs text-zinc-500">
                Recebe exatamente a taxa de entrega cobrada em cada pedido que entregar. Entrega grátis = R$ 0,00 para o entregador.
              </p>
            ) : (
              <Field
                label={form.payRule === 'percent_of_fee' ? 'Percentual (%)' : form.payRule === 'daily' ? 'Valor da diária (R$)' : 'Valor por entrega (R$)'}
                hint={
                  form.payRule === 'percent_of_fee'
                    ? 'da taxa de entrega cobrada do cliente'
                    : form.payRule === 'daily'
                      ? 'pago por dia em que fez entregas'
                      : 'pago por pedido entregue'
                }
              >
                <Input inputMode="decimal" value={form.payValue} onChange={(e) => set('payValue', e.target.value)} placeholder="0,00" />
              </Field>
            )}
          </div>
        </fieldset>

        {stores.length > 1 && (
          <fieldset className="rounded-xl border border-zinc-200 p-4">
            <legend className="px-1 text-sm font-medium">Lojas</legend>
            {!restricted && <Checkbox label="Atende todas as lojas" checked={form.allStores} onChange={(e) => set('allStores', e.target.checked)} />}
            {!form.allStores && (
              <div className="mt-3 flex flex-wrap gap-4">
                {stores.map((s) => (
                  <Checkbox
                    key={s.id}
                    label={s.name}
                    checked={form.storeIds.includes(s.id)}
                    onChange={(e) => set('storeIds', e.target.checked ? [...form.storeIds, s.id] : form.storeIds.filter((x) => x !== s.id))}
                  />
                ))}
              </div>
            )}
          </fieldset>
        )}

        <Checkbox label="Ativo (aparece para despachar pedidos)" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} />
        {courier?.isActive && !form.isActive && (
          <p className="-mt-2 text-xs text-zinc-500">
            Ao desativar, o acesso dele ao app do entregador também é encerrado. Ele continua vendo o histórico e o que tem a receber até você pagar.
          </p>
        )}
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}
