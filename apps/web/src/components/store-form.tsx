'use client';

import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Checkbox, Field, Input } from '@/components/ui';
import { centsToInput, parseBRL, type Store } from '@/lib/api';

export type StorePayload = Omit<Store, 'id' | 'isOpenNow' | 'openingHours' | 'specialHours' | 'isPaused' | 'isActive'>;

const EMPTY: StorePayload = {
  name: '',
  slug: '',
  phone: '',
  zipCode: '',
  street: '',
  number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
  latitude: 0,
  longitude: 0,
  timezone: 'America/Sao_Paulo',
  acceptsDelivery: true,
  acceptsPickup: true,
  acceptsDineIn: false,
  deliveryTimeMin: 30,
  deliveryTimeMax: 60,
  pickupTimeMin: 15,
  pickupTimeMax: 30,
  minOrderCents: 0,
  pizzaPricing: 'highest',
  showInMarketplace: false,
};

export function StoreForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial?: Partial<StorePayload>;
  submitLabel: string;
  onSubmit: (data: StorePayload) => Promise<void>;
}) {
  // só os campos que a API aceita (o GET da loja traz campos extras como id e horários)
  const [form, setForm] = useState<StorePayload>(() => {
    const base = { ...EMPTY };
    for (const k of Object.keys(EMPTY) as (keyof StorePayload)[]) {
      if (initial?.[k] !== undefined && initial[k] !== null) (base as Record<string, unknown>)[k] = initial[k];
    }
    return base;
  });
  const [minOrder, setMinOrder] = useState(centsToInput(initial?.minOrderCents ?? 0));
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof StorePayload>(k: K, v: StorePayload[K]) => setForm((f) => ({ ...f, [k]: v }));
  const text = (k: keyof StorePayload) => ({
    value: String(form[k] ?? ''),
    onChange: (e: { target: { value: string } }) => set(k, e.target.value as never),
  });
  const num = (k: keyof StorePayload) => ({
    type: 'number',
    value: String(form[k] ?? ''),
    onChange: (e: { target: { value: string } }) => set(k, Number(e.target.value) as never),
  });

  async function lookupCep() {
    const cep = form.zipCode.replace(/\D/g, '');
    if (cep.length !== 8) return;
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`).then((r) => r.json()).catch(() => null);
    if (!r || r.erro) return;
    setForm((f) => ({
      ...f,
      street: r.logradouro || f.street,
      neighborhood: r.bairro || f.neighborhood,
      city: r.localidade || f.city,
      state: r.uf || f.state,
    }));
  }

  function fillMyLocation() {
    navigator.geolocation?.getCurrentPosition(
      (pos) => setForm((f) => ({ ...f, latitude: pos.coords.latitude, longitude: pos.coords.longitude })),
      () => setError('Não foi possível obter sua localização'),
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaved('');
    if (!form.latitude && !form.longitude) {
      setError('Informe a localização da loja (latitude e longitude)');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        phone: form.phone || undefined,
        complement: form.complement || undefined,
        minOrderCents: parseBRL(minOrder),
      } as StorePayload;
      await onSubmit(payload);
      setSaved('Salvo!');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <Card title="Dados da loja">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Nome" className="sm:col-span-2">
            <Input required {...text('name')} />
          </Field>
          <Field label="Identificador (URL)" hint="ex.: centro">
            <Input required pattern="[a-z0-9\-]+" {...text('slug')} />
          </Field>
          <Field label="Telefone / WhatsApp">
            <Input {...text('phone')} />
          </Field>
        </div>
      </Card>

      <Card title="Endereço">
        <div className="grid gap-4 sm:grid-cols-6">
          <Field label="CEP" className="sm:col-span-2">
            <Input required {...text('zipCode')} onBlur={lookupCep} placeholder="00000-000" />
          </Field>
          <Field label="Rua" className="sm:col-span-4">
            <Input required {...text('street')} />
          </Field>
          <Field label="Número" className="sm:col-span-1">
            <Input required {...text('number')} />
          </Field>
          <Field label="Complemento" className="sm:col-span-2">
            <Input {...text('complement')} />
          </Field>
          <Field label="Bairro" className="sm:col-span-3">
            <Input required {...text('neighborhood')} />
          </Field>
          <Field label="Cidade" className="sm:col-span-4">
            <Input required {...text('city')} />
          </Field>
          <Field label="UF" className="sm:col-span-2">
            <Input required maxLength={2} {...text('state')} onChange={(e) => set('state', e.target.value.toUpperCase())} />
          </Field>
          <Field label="Latitude" className="sm:col-span-2">
            <Input required step="any" {...num('latitude')} />
          </Field>
          <Field label="Longitude" className="sm:col-span-2">
            <Input required step="any" {...num('longitude')} />
          </Field>
          <div className="flex items-end gap-2 sm:col-span-2">
            <Button type="button" variant="ghost" onClick={fillMyLocation}>
              Usar minha localização
            </Button>
          </div>
          {!!(form.latitude || form.longitude) && (
            <a
              className="text-sm text-brand underline sm:col-span-6"
              target="_blank"
              rel="noreferrer"
              href={`https://www.google.com/maps?q=${form.latitude},${form.longitude}`}
            >
              Conferir no mapa
            </a>
          )}
        </div>
      </Card>

      <Card title="Operação">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-6">
            <Checkbox label="Entrega" checked={form.acceptsDelivery} onChange={(e) => set('acceptsDelivery', e.target.checked)} />
            <Checkbox label="Retirada no balcão" checked={form.acceptsPickup} onChange={(e) => set('acceptsPickup', e.target.checked)} />
            <Checkbox label="Consumo no local" checked={form.acceptsDineIn} onChange={(e) => set('acceptsDineIn', e.target.checked)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-5">
            <Field label="Entrega: mín. (min)">
              <Input min={0} {...num('deliveryTimeMin')} />
            </Field>
            <Field label="Entrega: máx. (min)">
              <Input min={0} {...num('deliveryTimeMax')} />
            </Field>
            <Field label="Retirada: mín. (min)">
              <Input min={0} {...num('pickupTimeMin')} />
            </Field>
            <Field label="Retirada: máx. (min)">
              <Input min={0} {...num('pickupTimeMax')} />
            </Field>
            <Field label="Pedido mínimo (R$)">
              <Input inputMode="decimal" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} placeholder="0,00" />
            </Field>
            <Field label="Item com mais de um sabor (meio a meio)" className="sm:col-span-5" hint="Vale para as categorias com tamanhos e sabores: pizza, sorvete…">
              <select
                value={form.pizzaPricing ?? 'highest'}
                onChange={(e) => set('pizzaPricing', e.target.value as 'highest' | 'average')}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                <option value="highest">Cobrar pelo sabor mais caro</option>
                <option value="average">Cobrar pela média dos sabores</option>
              </select>
            </Field>
            <div className="flex flex-col gap-1 sm:col-span-5">
              <Checkbox
                label="Aparecer no marketplace"
                checked={form.showInMarketplace ?? false}
                onChange={(e) => set('showInMarketplace', e.target.checked)}
              />
              <span className="pl-6 text-xs text-zinc-500">
                A loja aparece na busca da cidade na página inicial da plataforma. O pedido continua no seu catálogo, com a sua marca.
              </span>
            </div>
          </div>
        </div>
      </Card>

      <Alert>{error}</Alert>
      <Alert kind="success">{saved}</Alert>
      <div>
        <Button disabled={saving}>{saving ? 'Salvando…' : submitLabel}</Button>
      </div>
    </form>
  );
}
